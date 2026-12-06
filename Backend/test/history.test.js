const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const http = require('supertest');
const { startDatabase, stopDatabase } = require('./helpers/database');
const User = require('../src/models/user.model');
const Account = require('../src/models/account.model');
const Transaction = require('../src/models/transaction.model');
const Ledger = require('../src/models/ledger.model');
const { execute } = require('../src/services/transaction.service');
let service, probe, alice, bob, outsider, system, a, b, empty, transfer;
process.env.JWT_SECRET = 'history-test-only-secret-not-for-production';
const token = user => jwt.sign({ userId: String(user._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
const get = (path, user = alice) => http(probe).get(path).set('Authorization', `Bearer ${token(user)}`);
before(async () => {
  await startDatabase();
  service = require('../src/services/history.service');
  const express = require('express');
  probe = express();
  probe.use(require('cookie-parser')());
  probe.use('/api', require('../src/routes/history.routes'));
  probe.use('/api/admin', require('../src/routes/admin.routes'));
  probe.use((error, req, res, next) => res.status(error.status || 500).json({ code: error.code || 'INTERNAL' }));
  await Promise.all([User.init(), Account.init(), Transaction.init(), Ledger.init()]);
  async function user(name, systemUser = false) { return User.create({name, email: `${name}@example.test`, password: 'fictional-password', systemUser}); }
  alice = await user('alice'); bob = await user('bob'); outsider = await user('outsider'); system = await user('issuer', true);
  async function account(owner, kind = 'ordinary') { return Account.create({user: owner._id, kind, formatVersion: 2, balancePaise: 0, currency: 'INR'}); }
  a = await account(alice); b = await account(bob); empty = await account(alice);
  const issuer = await account(system, 'system'); process.env.SYSTEM_ACCOUNT_ID = String(issuer._id);
  await execute({actor:system,operation:'funding',input:{toAccount:String(a._id),amountPaise:100000,idempotencyKey:'history-fund'}});
  transfer = (await execute({actor:alice,input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:10000,idempotencyKey:'history-transfer'}})).transaction;
});
after(stopDatabase);
test('empty history avoids a reversal-link query after authorization and compatibility checks', async () => {
  const original = Transaction.collection.find;
  let redundant = 0;
  Transaction.collection.find = function(filter, ...args) {
    if (filter.operation === 'reversal' && filter.reversalOf?.$in?.length === 0) redundant++;
    return original.call(this, filter, ...args);
  };
  try {
    const result = await service.list({actor:alice,accountId:String(empty._id)});
    assert.deepEqual(result.transactions, []);
    assert.equal(redundant, 0, 'empty pages must not send a reversal lookup to MongoDB');
    await assert.rejects(service.list({actor:bob,accountId:String(empty._id)}), {code:'ACCOUNT_NOT_FOUND'});
  } finally { Transaction.collection.find = original; }
});
test('owned history, either-owner detail and journal references are authorized and safely projected', async () => {
  await http(probe).get(`/api/accounts/${a._id}/transactions`).expect(401);
  await get(`/api/accounts/${a._id}/transactions`, bob).expect(404);
  const list = await get(`/api/accounts/${a._id}/transactions`).expect(200);
  assert.equal(list.body.transactions.length, 2);
  assert.equal(list.headers['cache-control'], 'no-store');
  assert.ok(list.body.transactions.every(row => !('fingerprint' in row) && !('idempotencyKey' in row) && !('actor' in row)));
  const detail = await get(`/api/transactions/${transfer._id}`, bob).expect(200);
  assert.equal(detail.body.ledgerEntries.length, 2);
  assert.ok(detail.body.ledgerEntries.every(row => row.transaction === String(transfer._id)));
  await get(`/api/transactions/${transfer._id}`, outsider).expect(404);
  const none = await get(`/api/accounts/${empty._id}/transactions`).expect(200);
  assert.deepEqual(none.body.transactions, []); assert.equal(none.body.nextCursor, null);
});
test('direction/type/status/date/exact-ID filters work and malformed query parameters fail safely', async () => {
  const base = `/api/accounts/${a._id}/transactions`;
  assert.equal((await get(`${base}?direction=outgoing`).expect(200)).body.transactions.length, 1);
  assert.equal((await get(`${base}?direction=incoming&operation=funding&status=COMPLETED`).expect(200)).body.transactions.length, 1);
  assert.equal((await get(`${base}?transactionId=${transfer._id}`).expect(200)).body.transactions.length, 1);
  assert.equal((await get(`${base}?start=2100-01-01T00:00:00.000Z`).expect(200)).body.transactions.length, 0);
  for (const suffix of ['?limit=0','?limit=101','?direction=sideways','?status=FAILED','?operation=arbitrary','?start=bad','?start=2027-01-01T00:00:00Z&end=2026-01-01T00:00:00Z','?direction[x]=incoming','?unknown=x','?limit=2&limit=3']) await get(base + suffix).expect(400);
  await get('/api/accounts/not-id/transactions').expect(400);
});
test('keyset pages preserve tied ordering and reject cursor tampering or context reuse', async () => {
  const when = new Date('2025-01-01T00:00:00.000Z');
  const ids = Array.from({length:4}, () => new mongoose.Types.ObjectId());
  await Transaction.collection.insertMany(ids.map((id,i) => ({_id:id,formatVersion:2,actor:alice._id,operation:'transfer',fromAccount:a._id,toAccount:b._id,amountPaise:1,currency:'INR',status:'COMPLETED',idempotencyKey:`tie-${i}`,fingerprint:'fixture',createdAt:when})));
  const base = `/api/accounts/${a._id}/transactions?end=2025-02-01T00:00:00.000Z&limit=2`;
  const first = (await get(base).expect(200)).body;
  const newer = new mongoose.Types.ObjectId();
  await Transaction.collection.insertOne({_id:newer,formatVersion:2,actor:alice._id,operation:'transfer',fromAccount:a._id,toAccount:b._id,amountPaise:1,currency:'INR',status:'COMPLETED',idempotencyKey:'newer',fingerprint:'fixture',createdAt:new Date('2025-01-02T00:00:00.000Z')});
  const second = (await get(`${base}&cursor=${first.nextCursor}`).expect(200)).body;
  const all = [...first.transactions,...second.transactions].map(row => row._id);
  assert.deepEqual(all, ids.map(String).sort().reverse());
  assert.equal(second.nextCursor, null);
  await get(`${base}&cursor=${first.nextCursor.slice(0,-2)}AA`).expect(400);
  await get(`/api/accounts/${empty._id}/transactions?end=2025-02-01T00:00:00.000Z&limit=2&cursor=${first.nextCursor}`).expect(400);
  await get(`${base}&direction=outgoing&cursor=${first.nextCursor}`).expect(400);
  await Transaction.collection.deleteMany({_id:{$in:[...ids,newer]}}); // disposable fixture only
});
test('summary and statement calculate exact historical opening/movement/closing totals and CSV safely', async () => {
  const funding = await Transaction.findOne({idempotencyKey:'history-fund'}).lean();
  await Ledger.collection.updateMany({transaction:funding._id},{$set:{createdAt:new Date('2025-01-01T00:00:00Z')}});
  await Ledger.collection.updateMany({transaction:transfer._id},{$set:{createdAt:new Date('2025-01-02T00:00:00Z')}});
  const base = `/api/accounts/${a._id}/transactions`;
  const statement = (await get(`${base}/statement?start=2025-01-02T00:00:00.000Z&end=2025-01-03T00:00:00.000Z`).expect(200)).body;
  assert.equal(statement.openingBalancePaise,'100000'); assert.equal(statement.debitPaise,'10000'); assert.equal(statement.creditPaise,'0'); assert.equal(statement.closingBalancePaise,'90000');
  const summary = (await get(`${base}/summary`).expect(200)).body;
  assert.equal(summary.creditPaise,'100000'); assert.equal(summary.debitPaise,'10000'); assert.equal(summary.closingBalancePaise,'90000');
  const csv = await get(`${base}/statement?format=csv`).expect(200);
  assert.match(csv.headers['content-type'],/text\/csv/); assert.match(csv.text,/100000/); assert.match(csv.headers['content-disposition'],/attachment/);
  await get(`${base}/statement`,bob).expect(404);
});
test('statement cap includes opening history; unsafe/legacy rows cannot produce a certified result', async () => {
  await assert.rejects(service.statement({actor:alice,accountId:String(a._id),query:{start:'2100-01-01T00:00:00.000Z'},limit:1}),{code:'HISTORY_LIMIT_EXCEEDED'});
  const row = await Ledger.collection.insertOne({account:a._id,type:'CREDIT',amount:1,createdAt:new Date('2025-01-01T00:00:00Z')});
  try { await get(`/api/accounts/${a._id}/transactions/statement`).expect(409); }
  finally { await Ledger.collection.deleteOne({_id:row.insertedId}); }
});
test('system monitoring and audit routes deny ordinary users and return bounded histories', async () => {
  await get('/api/admin/transactions').expect(403);
  await get('/api/admin/audit-events').expect(403);
  const monitor = await get('/api/admin/transactions?limit=1',system).expect(200);
  assert.equal(monitor.body.transactions.length,1); assert.equal(typeof monitor.body.nextCursor,'string');
  const events = await get('/api/admin/audit-events?limit=2',system).expect(200);
  assert.ok(Array.isArray(events.body.events));
});
test('detail rejects broken journal pairs and statements reject undated legacy evidence even with end filters', async () => {
  const entry = await Ledger.findOne({transaction:transfer._id,type:'CREDIT'}).lean();
  await Ledger.collection.updateOne({_id:entry._id},{$set:{amountPaise:999}});
  try { await get(`/api/transactions/${transfer._id}`).expect(409); }
  finally { await Ledger.collection.updateOne({_id:entry._id},{$set:{amountPaise:entry.amountPaise}}); }
  const inserted = await Ledger.collection.insertOne({account:a._id,amount:1,type:'CREDIT'});
  try { await get(`/api/accounts/${a._id}/transactions/statement?end=2025-02-01T00:00:00.000Z`).expect(409); }
  finally { await Ledger.collection.deleteOne({_id:inserted.insertedId}); }
});
test('large aggregate values stay exact and statement sessions end on success and cap failure', async () => {
  const arithmetic = service.totals(Array.from({length:20000},(_,i) => ({type:i%2 ? 'CREDIT':'DEBIT',amountPaise:1000000000000,createdAt:new Date()})),null);
  assert.equal(arithmetic.creditPaise,'10000000000000000'); assert.equal(arithmetic.debitPaise,'10000000000000000'); assert.equal(arithmetic.closingBalancePaise,'0');
  const original = mongoose.startSession; let ended = 0;
  mongoose.startSession = async function (...args) {
    const session = await original.apply(this,args), end = session.endSession.bind(session);
    session.endSession = async () => { ended++; return end(); }; return session;
  };
  try {
    const result = await service.statement({actor:alice,accountId:String(a._id)});
    assert.equal(result.creditPaise,'100000'); assert.equal(result.debitPaise,'10000'); assert.equal(result.closingBalancePaise,'90000');
    assert.equal(ended,1);
    await assert.rejects(service.statement({actor:alice,accountId:String(a._id),limit:1}),{code:'HISTORY_LIMIT_EXCEEDED'});
    assert.equal(ended,2);
  } finally { mongoose.startSession = original; }
});
test('history query indexes are present and a real outgoing query uses its compound index', async () => {
  const explanation = await Transaction.find({fromAccount:a._id}).sort({createdAt:-1,_id:-1}).hint({fromAccount:1,createdAt:-1,_id:-1}).limit(25).explain('executionStats');
  assert.equal(explanation.executionStats.nReturned,1);
  const stages = JSON.stringify(explanation.queryPlanner.winningPlan);
  assert.match(stages,/IXSCAN/); assert.doesNotMatch(stages,/"stage":"SORT"/);
  assert.equal(explanation.executionStats.totalKeysExamined,1);
  assert.equal(explanation.executionStats.totalDocsExamined,1);
});
test('actual application wiring exposes protected history and exact detail contracts', async () => {
  const app = require('../src/app');
  const result = await http(app).get(`/api/accounts/${a._id}/transactions`).set('Authorization',`Bearer ${token(alice)}`).expect(200);
  assert.equal(result.body.transactions.length,2);
  await http(app).get(`/api/transactions/${transfer._id}`).set('Authorization',`Bearer ${token(outsider)}`).expect(404);
});
test('corrupt account status and malformed journal references are integrity conflicts rather than valid data', async () => {
  await Account.collection.updateOne({_id:a._id},{$set:{status:'UNKNOWN'}});
  try { await get(`/api/accounts/${a._id}/transactions`).expect(409); }
  finally { await Account.collection.updateOne({_id:a._id},{$set:{status:'ACTIVE'}}); }
  const inserted = await Ledger.collection.insertOne({account:a._id,transaction:'bad',formatVersion:2,amountPaise:1,currency:'INR',type:'CREDIT',createdAt:new Date()});
  try { await get(`/api/accounts/${a._id}/transactions/statement`).expect(409); }
  finally { await Ledger.collection.deleteOne({_id:inserted.insertedId}); }
});
