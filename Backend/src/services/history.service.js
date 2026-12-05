const mongoose = require('mongoose');
const { createHmac, timingSafeEqual } = require('node:crypto');
const Account = require('../models/account.model');
const Transaction = require('../models/transaction.model');
const Ledger = require('../models/ledger.model');
const { MAX_AMOUNT_PAISE } = require('./transaction.service');
const fail = (status, code) => Object.assign(new Error(code), { status, code });
const oid = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
const asId = value => new mongoose.Types.ObjectId(value);
const safeMoney = value => Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_PAISE;
const txFields = { _id: 1, fromAccount: 1, toAccount: 1, amountPaise: 1, currency: 1, status: 1, operation: 1, createdAt: 1, reversalOf: 1, formatVersion: 1 };
const sort = { createdAt: -1, _id: -1 };
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) throw fail(400, 'INVALID_REQUEST');
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,19) !== value.slice(0,19)) throw fail(400, 'INVALID_REQUEST');
  return parsed;
}
function parse(query = {}, statement = false, audit = false) {
  const allowed = audit ? ['limit','cursor','subjectId','eventType'] : ['limit','cursor','direction','operation','status','start','end','transactionId','reversalStatus', ...(statement ? ['format'] : [])];
  if (!query || Object.keys(query).some(k => !allowed.includes(k)) || Object.values(query).some(v => typeof v !== 'string' || v.length > 4096)) throw fail(400, 'INVALID_REQUEST');
  const limit = query.limit === undefined ? 25 : /^\d+$/.test(query.limit) ? Number(query.limit) : NaN;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw fail(400, 'INVALID_REQUEST');
  if ((query.direction && !['incoming','outgoing'].includes(query.direction)) || (query.operation && !['transfer','funding','reversal'].includes(query.operation)) || (query.status && query.status !== 'COMPLETED') || (query.reversalStatus && !['REVERSED','NOT_REVERSED'].includes(query.reversalStatus))) throw fail(400,'INVALID_REQUEST');
  if ((query.transactionId && !oid(query.transactionId)) || (query.subjectId && !oid(query.subjectId)) || (query.eventType && !/^[A-Z_]{1,64}$/.test(query.eventType))) throw fail(400,'INVALID_REQUEST');
  if (query.format && !['json','csv'].includes(query.format)) throw fail(400,'INVALID_REQUEST');
  const start = query.start ? date(query.start) : null, end = query.end ? date(query.end) : null;
  if (start && end && start >= end) throw fail(400,'INVALID_REQUEST');
  if (statement && (query.cursor || query.direction || query.operation || query.status || query.transactionId || query.reversalStatus || query.limit)) throw fail(400,'INVALID_REQUEST');
  return { limit, start, end, direction: query.direction || null, operation: query.operation || null, status: query.status || null, transactionId: query.transactionId?.toLowerCase() || null, reversalStatus: query.reversalStatus || null, cursor: query.cursor || null, format: query.format || 'json', subjectId: query.subjectId?.toLowerCase() || null, eventType: query.eventType || null };
}
async function owned(actor, accountId, session) {
  if (!oid(accountId)) throw fail(400,'INVALID_REQUEST');
  const account = await Account.findOne({_id:accountId,user:actor._id}).session(session || null).lean();
  if (!account) throw fail(404,'ACCOUNT_NOT_FOUND');
  if (account.formatVersion !== 2 || account.currency !== 'INR' || !Number.isSafeInteger(account.balancePaise) || !['ordinary','system'].includes(account.kind) || !['ACTIVE','FROZEN','CLOSED'].includes(account.status) || (account.kind === 'ordinary' && account.balancePaise < 0)) throw fail(409,'INCOMPATIBLE_DATA');
  return account;
}
function sign(payload) {
  if (!process.env.JWT_SECRET) throw new Error('Cursor secret unavailable');
  const key = createHmac('sha256',process.env.JWT_SECRET).update('bank-history-cursor-v1').digest();
  return createHmac('sha256',key).update(payload).digest('base64url');
}
function encode(payload) { const body = Buffer.from(JSON.stringify(payload)).toString('base64url'); return `${body}.${sign(body)}`; }
function decode(cursor, context) {
  try {
    if (!/^[\w-]+\.[\w-]+$/.test(cursor) || cursor.length > 4096) throw new Error();
    const [body, signature] = cursor.split('.'), expected = sign(body);
    const actualBytes = Buffer.from(signature), expectedBytes = Buffer.from(expected);
    if (actualBytes.length !== expectedBytes.length || !timingSafeEqual(actualBytes,expectedBytes)) throw new Error();
    const payload = JSON.parse(Buffer.from(body,'base64url').toString());
    if (payload.v !== 1 || payload.context !== context || !oid(payload.lastId)) throw new Error();
    date(payload.lastDate); date(payload.upper);
    return payload;
  } catch { throw fail(400,'INVALID_CURSOR'); }
}
function pageFilter(filters, context) {
  const cursor = filters.cursor ? decode(filters.cursor,context) : { upper:new Date().toISOString() };
  const clauses = [{createdAt:{$lte:new Date(cursor.upper)}}];
  if (cursor.lastId) clauses.push({$or:[{createdAt:{$lt:new Date(cursor.lastDate)}},{createdAt:new Date(cursor.lastDate),_id:{$lt:asId(cursor.lastId)}}]});
  return { clauses, upper:cursor.upper };
}
function continuation(rows, limit, context, upper) {
  if (rows.length <= limit) return null;
  const last = rows[limit-1];
  return encode({v:1,context,upper,lastDate:new Date(last.createdAt).toISOString(),lastId:String(last._id)});
}
async function views(rows, accountId) {
  if (rows.length === 0) return [];
  for (const row of rows) validateTransaction(row);
  const reversed = await Transaction.find({formatVersion:2,operation:'reversal',reversalOf:{$in:rows.map(row => row._id)}}).select('_id reversalOf').lean();
  const links = new Map(reversed.map(row => [String(row.reversalOf),String(row._id)]));
  return rows.map(row => {
    const {formatVersion,...safe} = row;
    return {...safe,...(accountId ? {direction:String(row.toAccount) === String(accountId) ? 'incoming':'outgoing'} : {}),reversalStatus:links.has(String(row._id)) ? 'REVERSED':'NOT_REVERSED',reversalTransactionId:links.get(String(row._id)) || null};
  });
}
function validateTransaction(row) {
  if (!row || row.formatVersion !== 2 || !safeMoney(row.amountPaise) || row.currency !== 'INR' || row.status !== 'COMPLETED' || !['transfer','funding','reversal'].includes(row.operation) || !oid(String(row.fromAccount)) || !oid(String(row.toAccount)) || String(row.fromAccount) === String(row.toAccount) || !(row.createdAt instanceof Date) || !Number.isFinite(row.createdAt.getTime())) throw fail(409,'INCOMPATIBLE_DATA');
}
function validatePair(row, entries) {
  validateTransaction(row);
  const matches = (entry,type,account) => entry.formatVersion === 2 && entry.type === type && String(entry.account) === String(account) && String(entry.transaction) === String(row._id) && entry.amountPaise === row.amountPaise && entry.currency === 'INR';
  if (entries.length !== 2 || entries.filter(e => matches(e,'DEBIT',row.fromAccount)).length !== 1 || entries.filter(e => matches(e,'CREDIT',row.toAccount)).length !== 1) throw fail(409,'INCOMPATIBLE_DATA');
}
async function rejectUndatedLegacy(model, relevant, session) {
  if (await model.collection.findOne({$and:[relevant,{$or:[{formatVersion:{$ne:2}},{createdAt:{$not:{$type:'date'}}}]}]}, {session,maxTimeMS:10000})) throw fail(409,'INCOMPATIBLE_DATA');
}
async function list({actor,accountId,query = {},admin = false}) {
  const filters = parse(query);
  const account = admin ? null : await owned(actor,accountId);
  if (admin && !actor.systemUser) throw fail(403,'FORBIDDEN');
  const clauses = [];
  if (account) clauses.push(filters.direction === 'incoming' ? {toAccount:account._id} : filters.direction === 'outgoing' ? {fromAccount:account._id} : {$or:[{fromAccount:account._id},{toAccount:account._id}]});
  await rejectUndatedLegacy(Transaction,account ? {$or:[{fromAccount:account._id},{toAccount:account._id}]} : {});
  if (filters.direction && admin) throw fail(400,'INVALID_REQUEST');
  if (filters.operation) clauses.push({operation:filters.operation});
  if (filters.status) clauses.push({status:filters.status});
  if (filters.transactionId) clauses.push({_id:asId(filters.transactionId)});
  if (filters.start || filters.end) clauses.push({createdAt:{...(filters.start ? {$gte:filters.start} : {}),...(filters.end ? {$lt:filters.end} : {})}});
  const context = JSON.stringify(['transactions',admin ? 'admin':String(actor._id),accountId || null,{...filters,cursor:null,format:null}]);
  const page = pageFilter(filters,context); clauses.push(...page.clauses);
  const match = clauses.length ? {$and:clauses} : {};
  let rows;
  if (filters.reversalStatus) {
    rows = await Transaction.aggregate([{$match:match},{$sort:sort},{$lookup:{from:Transaction.collection.name,let:{original:'$_id'},pipeline:[{$match:{$expr:{$eq:['$reversalOf','$$original']},formatVersion:2,operation:'reversal'}},{$limit:1}],as:'reversals'}},{$match:{'reversals.0':{$exists:filters.reversalStatus === 'REVERSED'}}},{$limit:filters.limit+1},{$project:txFields}]).option({maxTimeMS:10000});
  } else rows = await Transaction.find(match).select(txFields).sort(sort).limit(filters.limit+1).maxTimeMS(10000).lean();
  const nextCursor = continuation(rows,filters.limit,context,page.upper);
  return {transactions:await views(rows.slice(0,filters.limit),account?._id),nextCursor};
}
async function detail({actor,transactionId}) {
  if (!oid(transactionId)) throw fail(400,'INVALID_REQUEST');
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const row = await Transaction.findById(transactionId).select(txFields).session(session).lean();
      if (!row) throw fail(404,'TRANSACTION_NOT_FOUND');
      const access = await Account.findOne({_id:{$in:[row.fromAccount,row.toAccount]},user:actor._id}).session(session).lean();
      if (!access) throw fail(404,'TRANSACTION_NOT_FOUND');
      await owned(actor,String(access._id),session);
      const entries = await Ledger.find({transaction:row._id}).session(session).limit(3).sort({type:1}).lean();
      validatePair(row,entries);
      const pairAccounts = await Account.countDocuments({_id:{$in:[row.fromAccount,row.toAccount]}}).session(session);
      if (pairAccounts !== 2) throw fail(409,'INCOMPATIBLE_DATA');
      const reversals = await Transaction.find({operation:'reversal',reversalOf:row._id,formatVersion:2}).session(session).select('_id').limit(2).lean();
      if (reversals.length > 1) throw fail(409,'INCOMPATIBLE_DATA');
      const {formatVersion,...safe} = row;
      return {transaction:{...safe,reversalStatus:reversals.length ? 'REVERSED':'NOT_REVERSED',reversalTransactionId:reversals.length ? String(reversals[0]._id):null},ledgerEntries:entries.map(({_id,account,transaction,amountPaise,currency,type}) => ({_id,account,transaction,amountPaise,currency,type}))};
    },{readConcern:{level:'snapshot'},timeoutMS:30000,maxCommitTimeMS:10000});
  } finally { await session.endSession(); }
}
function totals(rows,start) {
  let opening = 0n, credit = 0n, debit = 0n;
  for (const row of rows) {
    const amount = BigInt(row.amountPaise);
    if (start && row.createdAt < start) opening += row.type === 'CREDIT' ? amount:-amount;
    else if (row.type === 'CREDIT') credit += amount; else debit += amount;
  }
  return {openingBalancePaise:opening.toString(),creditPaise:credit.toString(),debitPaise:debit.toString(),closingBalancePaise:(opening+credit-debit).toString()};
}
async function statement({actor,accountId,query = {},limit = 10000}) {
  const filters = parse(query,true);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) throw new RangeError('Invalid statement cap');
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const account = await owned(actor,accountId,session);
      await rejectUndatedLegacy(Ledger,{account:account._id},session);
      const ledgerMatch = {account:account._id,...(filters.end ? {createdAt:{$lt:filters.end}} : {})};
      const rows = await Ledger.collection.find(ledgerMatch,{session,maxTimeMS:10000}).sort({createdAt:1,_id:1}).limit(limit+1).toArray();
      if (rows.length > limit) throw fail(503,'HISTORY_LIMIT_EXCEEDED');
      for (const row of rows) {
        if (row.formatVersion !== 2 || !safeMoney(row.amountPaise) || row.currency !== 'INR' || !['CREDIT','DEBIT'].includes(row.type) || !oid(String(row.transaction)) || !(row.createdAt instanceof Date)) throw fail(409,'INCOMPATIBLE_DATA');
      }
      const ids = [...new Map(rows.map(row => [String(row.transaction),row.transaction])).values()];
      const transactions = await Transaction.find({_id:{$in:ids}}).session(session).limit(limit+1).lean();
      if (transactions.length !== ids.length) throw fail(409,'INCOMPATIBLE_DATA');
      for (const transaction of transactions) validateTransaction(transaction);
      const accounts = [...new Map(transactions.flatMap(row => [row.fromAccount,row.toAccount]).map(value => [String(value),value])).values()];
      if (await Account.countDocuments({_id:{$in:accounts}}).session(session) !== accounts.length) throw fail(409,'INCOMPATIBLE_DATA');
      const pairEntries = await Ledger.find({transaction:{$in:ids}}).session(session).limit(limit*2+1).lean();
      const pairs = new Map();
      for (const row of pairEntries) {const key = String(row.transaction); if(!pairs.has(key)) pairs.set(key,[]); pairs.get(key).push(row);}
      for (const row of transactions) validatePair(row,pairs.get(String(row._id)) || []);
      const entries = rows.filter(row => !filters.start || row.createdAt >= filters.start).map(({_id,transaction,type,amountPaise,currency,createdAt}) => ({_id,transaction,type,amountPaise,currency,createdAt}));
      return {accountId:account._id,currency:'INR',start:filters.start,end:filters.end,...totals(rows,filters.start),entries};
    },{readConcern:{level:'snapshot'},readPreference:'primary',timeoutMS:30000,maxCommitTimeMS:10000});
  } finally { await session.endSession(); }
}
async function auditEvents({actor,query = {}}) {
  if (!actor.systemUser) throw fail(403,'FORBIDDEN');
  const Audit = require('../models/audit.model');
  const filters = parse(query,false,true);
  const context = JSON.stringify(['audit',String(actor._id),{...filters,cursor:null}]);
  const page = pageFilter(filters,context), clauses = [...page.clauses];
  if (filters.subjectId) clauses.push({subjectId:asId(filters.subjectId)});
  if (filters.eventType) clauses.push({eventType:filters.eventType});
  const rows = await Audit.find({$and:clauses}).select('_id eventType actor actorRole subjectType subjectId transaction reason result createdAt').sort(sort).limit(filters.limit+1).maxTimeMS(10000).lean();
  return {events:rows.slice(0,filters.limit),nextCursor:continuation(rows,filters.limit,context,page.upper)};
}
module.exports = {list,detail,statement,auditEvents,totals};
