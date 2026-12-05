const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startDatabase, stopDatabase } = require('./helpers/database');
const Account = require('../src/models/account.model');
const User = require('../src/models/user.model');
const Transaction = require('../src/models/transaction.model');
const Ledger = require('../src/models/ledger.model');
const http = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
let execute, createFinancialService, actor, system, source;
before(async () => {
  process.env.JWT_SECRET = 'transaction-api-test-only-secret';
  await startDatabase();
  ({ execute, createFinancialService } = require('../src/services/transaction.service'));
  await Promise.all([Account.init(), User.init(), Transaction.init(), Ledger.init()]);
  actor = await User.create({ name: 'Fictional Alice', email: 'alice@example.test', password: 'fictional-password' });
  system = await User.create({ name: 'Fictional Issuer', email: 'issuer@example.test', password: 'fictional-password', systemUser: true });
  source = await Account.create({ user: system._id, kind: 'system', formatVersion: 2, balancePaise: 0, currency: 'INR' });
  process.env.SYSTEM_ACCOUNT_ID = String(source._id);
});
after(stopDatabase);
async function account(user = actor) {
  return Account.create({ user: user._id, kind: 'ordinary', formatVersion: 2, balancePaise: 0, currency: 'INR' });
}
async function fund(to, amountPaise) {
  return execute({ actor: system, operation: 'funding', input: { toAccount: String(to._id), amountPaise, idempotencyKey: `fund-${to._id}` } });
}
function request(from, to, key, amountPaise = 10000) {
  return { actor, operation: 'transfer', input: { fromAccount: String(from._id), toAccount: String(to._id), amountPaise, idempotencyKey: key } };
}
async function verifyBalance(a) {
  const entries = await Ledger.find({ account: a._id }).lean();
  const sum = entries.reduce((s, e) => s + (e.type === 'CREDIT' ? e.amountPaise : -e.amountPaise), 0);
  assert.equal((await Account.findById(a._id)).balancePaise, sum);
}
test('paired transfer, sequential replay, payload conflict and actor-scoped keys', async () => {
  const a = await account(), b = await account();
  await fund(a, 50000);
  const req = request(a, b, 'paired');
  const result = await execute(req);
  assert.equal(result.replayed, false);
  const replay = await execute(req);
  assert.equal(replay.replayed, true);
  assert.equal(String(replay.transaction._id), String(result.transaction._id));
  await assert.rejects(execute(request(a, b, 'paired', 20000)), { code: 'IDEMPOTENCY_CONFLICT' });
  const entries = await Ledger.find({ transaction: result.transaction._id }).lean();
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map(e => e.type).sort(), ['CREDIT', 'DEBIT']);
  assert.ok(entries.every(e => e.amountPaise === 10000));
  await verifyBalance(a); await verifyBalance(b); await verifyBalance(source);
});
test('reject invalid money, account IDs, self transfer, foreign debit and non-system funding without writes', async () => {
  const a = await account(), b = await account();
  const count = await Transaction.countDocuments();
  for (const value of [0, -1, 1.5, '100', Number.MAX_SAFE_INTEGER, null]) {
    await assert.rejects(execute(request(a, b, 'invalid', value)), { code: 'INVALID_REQUEST' });
  }
  await assert.rejects(execute(request(a, a, 'self')), { code: 'INVALID_REQUEST' });
  const bad = request(a, b, 'id'); bad.input.fromAccount = 'bad';
  await assert.rejects(execute(bad), { code: 'INVALID_REQUEST' });
  await assert.rejects(execute({ ...request(source, b, 'foreign'), actor }), { status: 404 });
  await assert.rejects(execute({ actor, operation: 'funding', input: { toAccount: String(b._id), amountPaise: 100, idempotencyKey: 'forbidden' } }), { status: 403 });
  assert.equal(await Transaction.countDocuments(), count);
});
test('100 simultaneous withdrawals: exactly 10 commit and 90 report insufficient funds', async () => {
  const a = await account(), b = await account();
  await fund(a, 100000);
  const results = await Promise.allSettled(Array.from({ length: 100 }, (_, i) => execute(request(a, b, `withdraw-${i}`))));
  const success = results.filter(r => r.status === 'fulfilled');
  const failures = results.filter(r => r.status === 'rejected');
  assert.equal(success.length, 10);
  assert.equal(failures.length, 90);
  assert.ok(failures.every(r => r.reason.code === 'INSUFFICIENT_FUNDS'), failures.map(r => r.reason.code).join(','));
  assert.equal((await Account.findById(a._id)).balancePaise, 0);
  assert.equal((await Account.findById(b._id)).balancePaise, 100000);
  await verifyBalance(a); await verifyBalance(b);
});
test('concurrent duplicate payments have one effect and stable identity', async () => {
  const a = await account(), b = await account();
  await fund(a, 100000);
  const results = await Promise.all(Array.from({ length: 20 }, () => execute(request(a, b, 'duplicate'))));
  assert.equal(new Set(results.map(r => String(r.transaction._id))).size, 1);
  assert.equal(results.filter(r => !r.replayed).length, 1);
  assert.equal((await Account.findById(b._id)).balancePaise, 10000);
});
test('every write checkpoint rolls back without a claim, balance change or ledger residue', async () => {
  const a = await account(), b = await account(); await fund(a, 100000);
  const txCount = await Transaction.countDocuments(), ledgerCount = await Ledger.countDocuments();
  for (const stage of ['claimed', 'debited', 'credited', 'debit-ledger', 'credit-ledger']) {
    const fail = createFinancialService({ checkpoint: async name => { if (name === stage) throw new Error('controlled failure'); } });
    await assert.rejects(fail(request(a, b, `rollback-${stage}`)), /controlled failure/);
    assert.equal(await Transaction.countDocuments(), txCount);
    assert.equal(await Ledger.countDocuments(), ledgerCount);
    assert.equal((await Account.findById(a._id)).balancePaise, 100000);
    assert.equal((await Account.findById(b._id)).balancePaise, 0);
  }
  await execute(request(a, b, 'rollback-claimed'));
});
test('frozen accounts, currency mismatch, recipient overflow and legacy records fail closed', async () => {
  const a = await account(), b = await account(); await fund(a, 100000);
  await Account.collection.updateOne({ _id: b._id }, { $set: { status: 'FROZEN' } });
  await assert.rejects(execute(request(a, b, 'frozen')), { code: 'ACCOUNT_UNAVAILABLE' });
  await Account.collection.updateOne({ _id: b._id }, { $set: { status: 'ACTIVE', currency: 'USD' } });
  await assert.rejects(execute(request(a, b, 'currency')), { code: 'INCOMPATIBLE_DATA' });
  await Account.collection.updateOne({ _id: b._id }, { $set: { currency: 'INR', balancePaise: Number.MAX_SAFE_INTEGER } });
  await assert.rejects(execute(request(a, b, 'overflow')), { code: 'BALANCE_LIMIT' });
  await Account.collection.updateOne({ _id: b._id }, { $set: { balancePaise: 0 } });
  const legacy = await Ledger.collection.insertOne({ account: a._id, amount: 1, type: 'CREDIT' });
  await assert.rejects(execute(request(a, b, 'legacy')), { code: 'INCOMPATIBLE_DATA' });
  await Ledger.collection.deleteOne({ _id: legacy.insertedId }); // disposable fixture only
  await verifyBalance(a);
});
test('ledger rejects application mutation paths', async () => {
  const row = await Ledger.findOne();
  await assert.rejects(Ledger.updateOne({ _id: row._id }, { $set: { amountPaise: 1 } }), /immutable/i);
  await assert.rejects(Ledger.deleteMany({}), /immutable/i);
  await assert.rejects(Ledger.replaceOne({ _id: row._id }, row.toObject()), /immutable/i);
  await assert.rejects(Ledger.bulkWrite([{ deleteOne: { filter: { _id: row._id } } }]), /immutable/i);
  row.amountPaise = 1;
  await assert.rejects(row.save(), /immutable/i);
});
test('unknown fields and obsolete amount contract cannot silently alter request identity', async () => {
  const a = await account(), b = await account();
  for (const extra of [{ amount: 100 }, { currency: 'USD' }, { ignored: true }]) {
    const req = request(a, b, 'unknown-field'); Object.assign(req.input, extra);
    await assert.rejects(execute(req), { code: 'INVALID_REQUEST' });
  }
});
test('legacy global idempotency index is rejected without dropping or rewriting it', async () => {
  const a = await account(), b = await account();
  await Transaction.collection.createIndex({ idempotencyKey: 1 }, { unique: true, name: 'legacy_key_fixture', partialFilterExpression: { idempotencyKey: 'unused-legacy-key' } });
  try {
    await assert.rejects(execute(request(a, b, 'old-index')), { code: 'INCOMPATIBLE_DATA' });
    assert.ok((await Transaction.collection.indexes()).some(index => index.name === 'legacy_key_fixture'));
  } finally { await Transaction.collection.dropIndex('legacy_key_fixture'); } // test server only
});
test('transient database error retries once and commits one paired effect', async () => {
  const a = await account(), b = await account(); await fund(a, 100000);
  let calls = 0;
  const retry = createFinancialService({ checkpoint: async stage => {
    if (stage === 'debited' && calls++ === 0) throw new mongoose.mongo.MongoServerError({ message: 'injected transient conflict', errorLabels: ['TransientTransactionError'] });
  } });
  const result = await retry(request(a, b, 'transient'));
  assert.equal(calls, 2);
  assert.equal(await Ledger.countDocuments({ transaction: result.transaction._id }), 2);
  assert.equal((await Account.findById(b._id)).balancePaise, 10000);
});
test('uncertain commit acknowledgement resolves through the same idempotency key and always ends session', async () => {
  const a = await account(), b = await account(); await fund(a, 100000);
  const original = mongoose.startSession;
  let ended = 0;
  mongoose.startSession = async (...args) => {
    const session = await original.apply(mongoose, args);
    const withTransaction = session.withTransaction.bind(session), end = session.endSession.bind(session);
    session.withTransaction = async (...options) => {
      await withTransaction(...options); // Actual DB commit, then simulate a lost final acknowledgement.
      throw new mongoose.mongo.MongoServerError({ message: 'lost acknowledgement', errorLabels: ['UnknownTransactionCommitResult'] });
    };
    session.endSession = async () => { ended++; return end(); };
    return session;
  };
  try {
    const result = await execute(request(a, b, 'unknown-commit'));
    assert.equal(result.replayed, true);
    assert.equal(await Transaction.countDocuments({ idempotencyKey: 'unknown-commit' }), 1);
    assert.equal((await Account.findById(b._id)).balancePaise, 10000);
    assert.equal(ended, 1);
  } finally { mongoose.startSession = original; }
});
test('same keys remain independent across actors and operations', async () => {
  const bob = await User.create({ name: 'Fictional Bob', email: 'bob@example.test', password: 'fictional-password' });
  const a = await account(), b = await account(), c = await account(bob), d = await account(bob);
  await fund(a, 30000); await fund(c, 30000);
  await execute(request(a, b, 'scoped-key'));
  await execute({ ...request(c, d, 'scoped-key'), actor: bob });
  assert.equal(await Transaction.countDocuments({ idempotencyKey: 'scoped-key' }), 2);
  const ownedBySystem = await account(system);
  const funding = { actor: system, operation: 'funding', input: { toAccount: String(ownedBySystem._id), amountPaise: 30000, idempotencyKey: 'operation-scope' } };
  await execute(funding);
  await execute({ ...request(ownedBySystem, b, 'operation-scope'), actor: system });
  assert.equal(await Transaction.countDocuments({ actor: system._id, idempotencyKey: 'operation-scope' }), 2);
});
test('different concurrent payloads sharing a key commit only one and conflict the other', async () => {
  const a = await account(), b = await account(); await fund(a, 100000);
  const results = await Promise.allSettled([execute(request(a, b, 'competing', 10000)), execute(request(a, b, 'competing', 20000))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(await Transaction.countDocuments({ idempotencyKey: 'competing' }), 1);
  await verifyBalance(a); await verifyBalance(b);
});
test('concurrent opposing transfers preserve both balances and reconcile', async () => {
  const a = await account(), b = await account(); await fund(a, 100000); await fund(b, 100000);
  const results = await Promise.all(Array.from({ length: 40 }, (_, i) => execute(i % 2 ? request(a, b, `opposing-${i}`, 1000) : request(b, a, `opposing-${i}`, 1000))));
  assert.equal(results.length, 40);
  assert.equal((await Account.findById(a._id)).balancePaise, 100000);
  assert.equal((await Account.findById(b._id)).balancePaise, 100000);
  await verifyBalance(a); await verifyBalance(b);
});
test('funding rejects configuration changes and failures without minting partial money', async () => {
  const a = await account();
  const req = { actor: system, operation: 'funding', input: { toAccount: String(a._id), amountPaise: 10000, idempotencyKey: 'fund-failure' } };
  const configured = process.env.SYSTEM_ACCOUNT_ID;
  delete process.env.SYSTEM_ACCOUNT_ID;
  try { await assert.rejects(execute(req), { code: 'SYSTEM_ACCOUNT_NOT_CONFIGURED' }); }
  finally { process.env.SYSTEM_ACCOUNT_ID = configured; }
  const initial = (await Account.findById(source._id)).balancePaise;
  const fail = createFinancialService({ checkpoint: async stage => { if (stage === 'credit-ledger') throw new Error('funding failure'); } });
  await assert.rejects(fail(req), /funding failure/);
  assert.equal((await Account.findById(source._id)).balancePaise, initial);
  assert.equal((await Account.findById(a._id)).balancePaise, 0);
  assert.equal(await Transaction.countDocuments({ idempotencyKey: 'fund-failure' }), 0);
});
test('HTTP contract enforces authorization, funding, replay, conflicts, validation and sanitized failures', async () => {
  const a = await account(), b = await account();
  const token = user => jwt.sign({ userId: String(user._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const post = (path, user, body) => http(app).post(path).set('Authorization', `Bearer ${token(user)}`).send(body);
  const input = request(a, b, 'http-transfer').input;
  await http(app).post('/api/transactions').send(input).expect(401);
  await post('/api/transactions', actor, { ...input, amountPaise: 1.5 }).expect(400);
  const denied = await post('/api/transactions', actor, input).expect(409);
  assert.equal(denied.body.code, 'INSUFFICIENT_FUNDS');
  await post('/api/transactions', system, input).expect(404);
  const funding = { toAccount: String(a._id), amountPaise: 20000, idempotencyKey: 'http-funding' };
  await post('/api/transactions/system/initial-funds', actor, funding).expect(403);
  await post('/api/transactions/system/initial-funds', system, funding).expect(201);
  await post('/api/transactions/system/initial-funds', system, funding).expect(200);
  const result = await post('/api/transactions', actor, input).expect(201);
  const replay = await post('/api/transactions', actor, input).expect(200);
  assert.equal(result.body.transaction._id, replay.body.transaction._id);
  await post('/api/transactions', actor, { ...input, amountPaise: 1 }).expect(409);
  const { reconcile } = require('../src/services/reconciliation.service');
  assert.equal((await reconcile()).healthy, true);
});
