const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Account = require('../models/account.model');
const Transaction = require('../models/transaction.model');
const Ledger = require('../models/ledger.model');
const User = require('../models/user.model');
const Audit = require('../models/audit.model');
const { recordFinancial } = require('./audit.service');
const MAX_AMOUNT_PAISE = 1000000000000;
function fail(status, code) { return Object.assign(new Error(code), { status, code }); }
const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
function validate(input, operation) {
  if (operation === 'reversal') {
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['originalId','reason','idempotencyKey'].includes(key))
      || !validId(input.originalId) || typeof input.reason !== 'string' || input.reason.trim().length < 3 || input.reason.trim().length > 500
      || /[\x00-\x1f\x7f]/.test(input.reason) || typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey)) throw fail(400,'INVALID_REQUEST');
    return;
  }
  const allowed = operation === 'funding' ? ['toAccount', 'amountPaise', 'idempotencyKey'] : ['fromAccount', 'toAccount', 'amountPaise', 'idempotencyKey'];
  if (!input || !['transfer', 'funding'].includes(operation)
    || !validId(input.toAccount) || (operation === 'transfer' && !validId(input.fromAccount))
    || !Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 || input.amountPaise > MAX_AMOUNT_PAISE
    || typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey)
    || Object.keys(input).some(key => !allowed.includes(key))) throw fail(400, 'INVALID_REQUEST');
}
async function requireFinancialIndexes(operation) {
  const indexes = await Transaction.collection.indexes();
  if (indexes.some(index => index.unique && Object.keys(index.key).length === 1 && index.key.idempotencyKey)) throw fail(409, 'INCOMPATIBLE_DATA');
  const scoped = indexes.some(index => index.unique && JSON.stringify(index.key) === JSON.stringify({ actor: 1, operation: 1, idempotencyKey: 1 }));
  const paired = (await Ledger.collection.indexes()).some(index => index.unique && JSON.stringify(index.key) === JSON.stringify({ transaction: 1, type: 1 }));
  const reversal = operation !== 'reversal' || indexes.some(index => index.unique && JSON.stringify(index.key) === JSON.stringify({reversalOf:1})
    && index.partialFilterExpression?.formatVersion === 2 && index.partialFilterExpression?.operation === 'reversal');
  if (!scoped || !paired || !reversal) throw fail(503, 'FINANCIAL_INDEXES_NOT_READY');
}
async function rejectLegacy(session) {
  for (const model of [Account, Transaction, Ledger]) {
    if (await model.exists({ formatVersion: { $ne: 2 } }).session(session)) throw fail(409, 'INCOMPATIBLE_DATA');
  }
}
function compatible(a) {
  return a && a.formatVersion === 2 && a.currency === 'INR' && Number.isSafeInteger(a.balancePaise)
    && ['ordinary', 'system'].includes(a.kind) && (a.kind === 'system' || a.balancePaise >= 0);
}
function replay(row, fingerprint) {
  if (row.fingerprint !== fingerprint) throw fail(409, 'IDEMPOTENCY_CONFLICT');
  return { transaction: row, replayed: true };
}
// Constructor-injected checkpoint supports isolated failures; never derived from HTTP input.
function createFinancialCore({ checkpoint = async () => {} } = {}) {
  return async function execute({ actor, operation = 'transfer', input }) {
    validate(input, operation);
    if (!actor?._id) throw fail(401, 'UNAUTHORIZED');
    await requireFinancialIndexes(operation);
    await Audit.init();
    await require('./outbox.service').initializeOutbox();
    if (operation === 'funding' || operation === 'reversal') {
      const issuer = await User.findById(actor._id).select('+systemUser');
      if (!issuer?.systemUser) throw fail(403, 'FORBIDDEN');
      if (operation === 'funding' && !validId(process.env.SYSTEM_ACCOUNT_ID)) throw fail(503, 'SYSTEM_ACCOUNT_NOT_CONFIGURED');
    }
    const ordinaryFrom = operation === 'reversal' ? null : (operation === 'funding' ? process.env.SYSTEM_ACCOUNT_ID : input.fromAccount).toLowerCase();
    const ordinaryTo = operation === 'reversal' ? null : input.toAccount.toLowerCase();
    if (operation !== 'reversal' && ordinaryFrom === ordinaryTo) throw fail(400, 'INVALID_REQUEST');
    const fingerprintFor = row => createHash('sha256').update(JSON.stringify(operation === 'reversal'
      ? [operation,input.originalId.toLowerCase(),input.reason.trim(),String(row.fromAccount),String(row.toAccount),row.amountPaise,row.currency]
      : [operation,ordinaryFrom,ordinaryTo,input.amountPaise,'INR'])).digest('hex');
    const key = { actor: actor._id, operation, idempotencyKey: input.idempotencyKey, formatVersion: 2 };
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
        await rejectLegacy(session);
        const author = await User.findById(actor._id).select('+systemUser').session(session);
        if (!author) throw fail(401,'UNAUTHORIZED');
        if (operation !== 'transfer' && !author.systemUser) throw fail(403,'FORBIDDEN');
        const previous = await Transaction.findOne(key).session(session).lean();
        if (previous) return replay(previous, fingerprintFor(previous));
        let fromAccount = ordinaryFrom, toAccount = ordinaryTo, amountPaise = input.amountPaise;
        let original, auditId;
        if (operation === 'reversal') {
          original = await Transaction.findById(input.originalId).session(session).lean();
          if (!original) throw fail(404,'TRANSACTION_NOT_FOUND');
          if (original.formatVersion !== 2 || original.operation !== 'transfer' || original.status !== 'COMPLETED' || original.reversalOf
            || original.currency !== 'INR' || !Number.isSafeInteger(original.amountPaise) || original.amountPaise <= 0 || original.amountPaise > MAX_AMOUNT_PAISE
            || String(original.fromAccount) === String(original.toAccount)) throw fail(409,'REVERSAL_NOT_ELIGIBLE');
          if (![original.fromAccount,original.toAccount,original.actor].every(value=>validId(String(value)))) throw fail(409,'INCOMPATIBLE_DATA');
          if (await Transaction.exists({formatVersion:2,operation:'reversal',reversalOf:original._id}).session(session)) throw fail(409,'ALREADY_REVERSED');
          fromAccount = String(original.toAccount); toAccount = String(original.fromAccount); amountPaise = original.amountPaise;
          auditId = new mongoose.Types.ObjectId();
        }
        const fingerprint = fingerprintFor({fromAccount,toAccount,amountPaise,currency:'INR'});
        const from = await Account.findOne({ _id: fromAccount, ...(operation === 'reversal' ? {} : {user:actor._id}) }).session(session).lean();
        if (!from) throw fail(404, 'ACCOUNT_NOT_FOUND');
        const to = await Account.findById(toAccount).session(session).lean();
        if (!to) throw fail(404, 'ACCOUNT_NOT_FOUND');
        if (!compatible(from) || !compatible(to)) throw fail(409, 'INCOMPATIBLE_DATA');
        if (from.status !== 'ACTIVE' || to.status !== 'ACTIVE') throw fail(409, 'ACCOUNT_UNAVAILABLE');
        if (to.kind !== 'ordinary' || (operation !== 'funding' && from.kind !== 'ordinary')
          || (operation === 'funding' && from.kind !== 'system')) throw fail(403, 'FORBIDDEN_ACCOUNT_KIND');
        if (original) {
          if (String(original.actor) !== String(to.user)) throw fail(409,'INCOMPATIBLE_DATA');
          const entries = await Ledger.find({transaction:original._id}).session(session).limit(3).lean();
          const matches = (entry,type,account) => entry.formatVersion === 2 && entry.currency === 'INR'
            && entry.amountPaise === original.amountPaise && entry.type === type
            && String(entry.account) === String(account) && String(entry.transaction) === String(original._id);
          if (entries.length !== 2 || entries.filter(entry=>matches(entry,'DEBIT',original.fromAccount)).length !== 1
            || entries.filter(entry=>matches(entry,'CREDIT',original.toAccount)).length !== 1) throw fail(409,'INCOMPATIBLE_DATA');
        }
        const [transaction] = await Transaction.create([{
          ...key, fromAccount, toAccount, amountPaise,
          currency: 'INR', fingerprint, status: 'COMPLETED',
          ...(original ? {reversalOf:original._id,authorizationAudit:auditId} : {}),
        }], { session });
        await checkpoint('claimed');
        const debit = await Account.updateOne({
          _id: fromAccount, user: operation === 'reversal' ? from.user : actor._id, formatVersion: 2, status: 'ACTIVE',
          balancePaise: { $gte: operation === 'funding' ? -Number.MAX_SAFE_INTEGER + amountPaise : amountPaise },
        }, { $inc: { balancePaise: -amountPaise } }, { session });
        if (debit.modifiedCount !== 1) throw fail(409, operation === 'funding' ? 'BALANCE_LIMIT' : 'INSUFFICIENT_FUNDS');
        await checkpoint('debited');
        const credit = await Account.updateOne({
          _id: toAccount, formatVersion: 2, status: 'ACTIVE',
          balancePaise: { $lte: Number.MAX_SAFE_INTEGER - amountPaise },
        }, { $inc: { balancePaise: amountPaise } }, { session });
        if (credit.modifiedCount !== 1) throw fail(409, 'BALANCE_LIMIT');
        await checkpoint('credited');
        await Ledger.create([{ formatVersion: 2, transaction: transaction._id, account: fromAccount, type: 'DEBIT', currency: 'INR', amountPaise }], { session });
        await checkpoint('debit-ledger');
        await Ledger.create([{ formatVersion: 2, transaction: transaction._id, account: toAccount, type: 'CREDIT', currency: 'INR', amountPaise }], { session });
        await checkpoint('credit-ledger');
        await recordFinancial({transaction,actorRole:author.systemUser?'system':'user',session,
          ...(operation === 'reversal' ? {reason:input.reason.trim(),auditId} : {})});
        await checkpoint('audited');
        await require('./outbox.service').appendFinancialOutbox({transaction,session});
        await checkpoint('outboxed');
        return { transaction: transaction.toObject(), replayed: false };
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 10000, timeoutMS: 60000 });
    } catch (error) {
      // Driver retries conflicts and uncertain commits within a bounded time budget.
      // Resolve duplicate claims/unknown commits only by this actor's same key.
      if (error.code === 11000 || error.hasErrorLabel?.('UnknownTransactionCommitResult')) {
        const previous = await Transaction.findOne(key).read('primary').readConcern('majority').lean();
        if (previous) return replay(previous, fingerprintFor(previous));
        if (operation === 'reversal' && await Transaction.exists({formatVersion:2,operation:'reversal',reversalOf:input.originalId}).read('primary').readConcern('majority')) throw fail(409,'ALREADY_REVERSED');
        throw fail(503, 'RETRY_SAME_KEY');
      }
      if (error.hasErrorLabel?.('TransientTransactionError') || error.name === 'MongoOperationTimeoutError') throw fail(503, 'RETRY_SAME_KEY');
      throw error;
    } finally { await session.endSession(); }
  };
}
function createFinancialService(options={}){
  const core=createFinancialCore(options);
  return async command=>{
    const {getActiveTelemetry,observeSafely}=require('../observability/active');
    const {safeRequestId}=require('../observability/logger');
    const operation=command?.operation===undefined?'transfer':command.operation,requestId=safeRequestId(command?.requestId);
    const record=(outcome,transaction)=>{
      if(!['transfer','funding','reversal'].includes(operation))return;
      observeSafely(options.telemetry||getActiveTelemetry(),'observeFinancial',{
        operation,outcome,requestId,...(transaction?{transactionId:String(transaction._id)}:{}),
      });
    };
    try{const result=await core(command);record(result.replayed?'replayed_ack':'new_ack',result.transaction);return result;}
    catch(error){
      const outcome=['IDEMPOTENCY_CONFLICT','ALREADY_REVERSED'].includes(error.code)?'conflict':
        error.code==='RETRY_SAME_KEY'?'retry':error.status>=400&&error.status<500?'rejected':'error';
      record(outcome);throw error;
    }
  };
}
module.exports = { execute: createFinancialService(), createFinancialService, MAX_AMOUNT_PAISE };
