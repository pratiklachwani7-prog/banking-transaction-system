const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { startDatabase, stopDatabase } = require('./helpers/database');
const User = require('../src/models/user.model');
const Account = require('../src/models/account.model');
const app = require('../src/app');
let owner, other, admin, source, serial = 0;
before(async () => {
  process.env.JWT_SECRET = 'lifecycle-test-only-never-production';
  await startDatabase();
  await Promise.all([User.init(), Account.init()]);
  owner = await User.create({ name: 'Fictional Owner', email: 'lifecycle-owner@example.test', password: 'fictional-password' });
  other = await User.create({ name: 'Fictional Other', email: 'lifecycle-other@example.test', password: 'fictional-password' });
  admin = await User.create({ name: 'Fictional Admin', email: 'lifecycle-admin@example.test', password: 'fictional-password', systemUser: true });
  source = await account(admin, 'system');
  process.env.SYSTEM_ACCOUNT_ID = String(source._id);
});
after(stopDatabase);
function account(user = owner, kind = 'ordinary') {
  return Account.create({ user: user._id, kind, currency: 'INR', formatVersion: 2, balancePaise: 0 });
}
const service = () => require('../src/services/account-lifecycle.service');
const audit = () => require('../src/models/audit.model');
function command(a, operation, input = {}, actor = owner) {
  return { actor, accountId: String(a._id), operation, input: { expectedRevision: 0, idempotencyKey: `lifecycle-${++serial}`, ...input } };
}
function token(user) { return jwt.sign({ userId: String(user._id) }, process.env.JWT_SECRET, { expiresIn: '1h' }); }
async function fund(a, amountPaise = 10000) {
  const Transaction = require('../src/models/transaction.model'), Ledger = require('../src/models/ledger.model');
  await Promise.all([Transaction.init(), Ledger.init(), audit().init()]);
  return require('../src/services/transaction.service').execute({ actor: admin, operation: 'funding', input: { toAccount: String(a._id), amountPaise, idempotencyKey: `lifecycle-fund-${++serial}` } });
}
function transfer(a, b) {
  return { actor: owner, operation: 'transfer', input: { fromAccount: String(a._id), toAccount: String(b._id), amountPaise: 1000, idempotencyKey: `lifecycle-transfer-${++serial}` } };
}
test('owned account details are available and foreign details do not leak', async () => {
  const a = await account();
  await request(app).get(`/api/accounts/${a._id}`).set('Authorization', `Bearer ${token(owner)}`).expect(200);
  await request(app).get(`/api/accounts/${a._id}`).set('Authorization', `Bearer ${token(other)}`).expect(404);
  await request(app).get('/api/accounts/not-valid').set('Authorization', `Bearer ${token(owner)}`).expect(400);
});
test('public account creation atomically records a zero owned ordinary account and audit', async () => {
  const result = await service().createAccount({ actor: owner });
  assert.equal(result.balancePaise, 0); assert.equal(result.kind, 'ordinary'); assert.equal(result.revision, 0);
  const entry = await audit().findOne({ subjectId: result._id, eventType: 'ACCOUNT_CREATED' }).lean();
  assert.ok(entry); assert.equal(String(entry.actor), String(owner._id));
});
test('system freezes and unfreezes; owner closes zero active account; closed is terminal', async () => {
  const a = await account();
  const freeze = await service().execute(command(a, 'state', { status: 'FROZEN', reason: 'Fictional investigation' }, admin));
  assert.equal(freeze.account.status, 'FROZEN'); assert.equal(freeze.account.revision, 1);
  await assert.rejects(service().execute(command(a, 'close', { expectedRevision: 1 })), { code: 'INVALID_TRANSITION' });
  await service().execute(command(a, 'state', { status: 'ACTIVE', reason: 'Fictional resolved', expectedRevision: 1 }, admin));
  const closed = await service().execute(command(a, 'close', { expectedRevision: 2 }));
  assert.equal(closed.account.status, 'CLOSED');
  await assert.rejects(service().execute(command(a, 'state', { status: 'ACTIVE', reason: 'No reopening', expectedRevision: 3 }, admin)), { code: 'INVALID_TRANSITION' });
});
test('ownership, persisted role and system account boundaries are enforced', async () => {
  const a = await account();
  await assert.rejects(service().execute(command(a, 'settings', { nickname: 'Foreign' }, other)), { status: 404 });
  await assert.rejects(service().execute(command(a, 'state', { status: 'FROZEN', reason: 'Forged role' })), { status: 403 });
  await assert.rejects(service().execute(command(source, 'state', { status: 'FROZEN', reason: 'Protect issuer' }, admin)), { code: 'PROTECTED_SYSTEM_ACCOUNT' });
  await assert.rejects(service().execute(command(source, 'settings', { nickname: 'Issuer' }, admin)), { code: 'PROTECTED_SYSTEM_ACCOUNT' });
});
test('settings are bounded and cannot inject financial or ownership fields', async () => {
  const a = await account();
  for (const extra of [{ balancePaise: 100 }, { user: String(other._id) }, { kind: 'system' }, { status: 'CLOSED' }]) {
    await assert.rejects(service().execute(command(a, 'settings', { nickname: 'Wallet', ...extra })), { code: 'INVALID_REQUEST' });
  }
  for (const nickname of ['', 'x'.repeat(81), null, { $gt: '' }]) {
    await assert.rejects(service().execute(command(a, 'settings', { nickname })), { code: 'INVALID_REQUEST' });
  }
  const result = await service().execute(command(a, 'settings', { nickname: ' Wallet ' }));
  assert.equal(result.account.nickname, 'Wallet'); assert.equal(result.account.revision, 1);
});
test('nonzero closure, stale revision, malformed revision and invalid state fail safely', async () => {
  const a = await account();
  await Account.collection.updateOne({ _id: a._id }, { $set: { balancePaise: 1 } });
  await assert.rejects(service().execute(command(a, 'close')), { code: 'NONZERO_BALANCE' });
  await Account.collection.updateOne({ _id: a._id }, { $set: { balancePaise: 0, revision: 1 } });
  await assert.rejects(service().execute(command(a, 'settings', { nickname: 'Stale' })), { code: 'STALE_REVISION' });
  for (const revision of [null, -1, 1.5]) {
    await Account.collection.updateOne({ _id: a._id }, { $set: { revision } });
    await assert.rejects(service().execute(command(a, 'settings', { nickname: 'Malformed' })), { code: 'INCOMPATIBLE_DATA' });
  }
  await assert.rejects(service().execute(command(a, 'state', { status: 'SUSPENDED', reason: 'Unsupported state' }, admin)), { code: 'INVALID_REQUEST' });
});
test('same scoped key replays before stale state checks and changed account or payload conflicts', async () => {
  const a = await account(), b = await account();
  const req = command(a, 'settings', { nickname: 'First', idempotencyKey: 'stable-setting' });
  const first = await service().execute(req);
  await service().execute(command(a, 'close', { expectedRevision: 1 }));
  const replay = await service().execute(req);
  assert.equal(replay.replayed, true); assert.deepEqual(replay.account, first.account);
  await assert.rejects(service().execute({ ...req, input: { ...req.input, nickname: 'Different' } }), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(service().execute({ ...req, accountId: String(b._id) }), { code: 'IDEMPOTENCY_CONFLICT' });
});
test('competing transitions from an absent revision commit exactly one change', async () => {
  const a = await account();
  await Account.collection.updateOne({ _id: a._id }, { $unset: { revision: '' } });
  const outcomes = await Promise.allSettled([
    service().execute(command(a, 'settings', { nickname: 'One' })),
    service().execute(command(a, 'settings', { nickname: 'Two' })),
  ]);
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(r => r.status === 'rejected').reason.code, 'STALE_REVISION');
  assert.equal((await Account.findById(a._id).lean()).revision, 1);
});
test('concurrent identical lifecycle keys commit one action and one audit event', async () => {
  const a = await account(), req = command(a, 'settings', { nickname: 'Only once', idempotencyKey: 'concurrent-action' });
  const results = await Promise.all(Array.from({ length: 10 }, () => service().execute(req)));
  assert.equal(results.filter(r => !r.replayed).length, 1);
  assert.equal(new Set(results.map(r => r.eventId)).size, 1);
  assert.equal((await Account.findById(a._id).lean()).revision, 1);
});
test('claim, state and audit failure checkpoints roll back revision and command identity', async () => {
  const a = await account();
  for (const stage of ['claimed', 'state-updated', 'audited']) {
    const execute = service().createLifecycleService({ checkpoint: async point => { if (point === stage) throw new Error('controlled lifecycle failure'); } });
    const req = command(a, 'settings', { nickname: 'Rollback' });
    const count = await audit().countDocuments();
    await assert.rejects(execute(req), /controlled lifecycle failure/);
    assert.equal((await Account.findById(a._id).lean()).revision ?? 0, 0);
    assert.equal(await audit().countDocuments(), count);
    await service().execute(req);
    await Account.collection.updateOne({ _id: a._id }, { $unset: { nickname: '', revision: '' } }); // isolated reset
  }
});
test('actual committed command with lost acknowledgement recovers one stable result and ends session', async () => {
  const a = await account(), req = command(a, 'settings', { nickname: 'Acknowledged eventually' });
  const start = mongoose.startSession; let ended = 0;
  mongoose.startSession = async (...args) => {
    const session = await start.apply(mongoose, args), run = session.withTransaction.bind(session), end = session.endSession.bind(session);
    session.withTransaction = async (...options) => {
      await run(...options);
      throw new mongoose.mongo.MongoServerError({ message: 'lost acknowledgement', errorLabels: ['UnknownTransactionCommitResult'] });
    };
    session.endSession = async () => { ended++; return end(); };
    return session;
  };
  try {
    const result = await service().execute(req);
    assert.equal(result.replayed, true); assert.equal(result.account.revision, 1); assert.equal(ended, 1);
    assert.equal(await audit().countDocuments({ _id: result.eventId }), 1);
  } finally { mongoose.startSession = start; }
});
test('creation audit failure rolls back the new account', async () => {
  const Audit = audit(), create = Audit.create;
  const accountsBefore = await Account.countDocuments(), eventsBefore = await Audit.countDocuments();
  Audit.create = async () => { throw new Error('controlled account creation audit failure'); };
  try {
    await assert.rejects(service().createAccount({ actor: owner }), /controlled account creation audit failure/);
    assert.equal(await Account.countDocuments(), accountsBefore);
    assert.equal(await Audit.countDocuments(), eventsBefore);
  } finally { Audit.create = create; }
});
test('freeze racing transfers on source and recipient forces a safe serial outcome', async () => {
  for (const side of ['source', 'recipient']) {
    const a = await account(), b = await account(); await fund(a);
    const target = side === 'source' ? a : b;
    let entered, release, claimed;
    const enteredPromise = new Promise(resolve => { entered = resolve; });
    const releasePromise = new Promise(resolve => { release = resolve; });
    const claimPromise = new Promise(resolve => { claimed = resolve; });
    const freeze = service().createLifecycleService({ checkpoint: async stage => { if (stage === 'state-updated') { entered(); await releasePromise; } } });
    const frozen = freeze(command(target, 'state', { status: 'FROZEN', reason: 'Concurrent fictional freeze' }, admin));
    await enteredPromise;
    const move = require('../src/services/transaction.service').createFinancialService({ checkpoint: async stage => { if (stage === 'claimed') claimed(); } });
    const moved = move(transfer(a, b)).then(value => ({ value }), error => ({ error }));
    await claimPromise; release();
    await frozen;
    const outcome = await moved;
    assert.equal(outcome.error?.code, 'ACCOUNT_UNAVAILABLE');
    assert.equal((await Account.findById(a._id)).balancePaise, 10000);
    assert.equal((await Account.findById(b._id)).balancePaise, 0);
    await service().execute(command(target, 'state', { status: 'ACTIVE', reason: 'Concurrent test resolved', expectedRevision: 1 }, admin));
  }
});
test('closure racing an incoming transfer prevents later credit to the closed recipient', async () => {
  const a = await account(), b = await account(); await fund(a);
  let entered, release, claimed;
  const enteredPromise = new Promise(resolve => { entered = resolve; });
  const releasePromise = new Promise(resolve => { release = resolve; });
  const claimPromise = new Promise(resolve => { claimed = resolve; });
  const close = service().createLifecycleService({ checkpoint: async stage => { if (stage === 'state-updated') { entered(); await releasePromise; } } });
  const closed = close(command(b, 'close')); await enteredPromise;
  const move = require('../src/services/transaction.service').createFinancialService({ checkpoint: async stage => { if (stage === 'claimed') claimed(); } });
  const moved = move(transfer(a, b)).then(value => ({ value }), error => ({ error }));
  await claimPromise; release(); await closed;
  assert.equal((await moved).error?.code, 'ACCOUNT_UNAVAILABLE');
  const recipient = await Account.findById(b._id).lean();
  assert.equal(recipient.status, 'CLOSED'); assert.equal(recipient.balancePaise, 0);
});
test('inactive transfers reject, closed history is preserved and lifecycle leaves financial reconciliation healthy', async () => {
  const a = await account(), b = await account(); await fund(a);
  const Transaction = require('../src/models/transaction.model'), Ledger = require('../src/models/ledger.model');
  const transactionCount = await Transaction.countDocuments(), ledgerCount = await Ledger.countDocuments();
  await service().execute(command(b, 'state', { status: 'FROZEN', reason: 'Test restricted recipient' }, admin));
  await assert.rejects(require('../src/services/transaction.service').execute(transfer(a, b)), { code: 'ACCOUNT_UNAVAILABLE' });
  assert.equal(await Transaction.countDocuments(), transactionCount); assert.equal(await Ledger.countDocuments(), ledgerCount);
  const { reconcile } = require('../src/services/reconciliation.service');
  assert.equal((await reconcile()).healthy, true);
});
test('closing a drained account preserves its historical transactions and ledger byte for byte', async () => {
  const a = await account(), b = await account(); await fund(a);
  const req = transfer(a, b); req.input.amountPaise = 10000;
  await require('../src/services/transaction.service').execute(req);
  const Transaction = require('../src/models/transaction.model'), Ledger = require('../src/models/ledger.model');
  const transactionRows = await Transaction.collection.find({ $or: [{ fromAccount: a._id }, { toAccount: a._id }] }).sort({ _id: 1 }).toArray();
  const ledgerRows = await Ledger.collection.find({ account: a._id }).sort({ _id: 1 }).toArray();
  await service().execute(command(a, 'close'));
  assert.deepEqual(await Transaction.collection.find({ $or: [{ fromAccount: a._id }, { toAccount: a._id }] }).sort({ _id: 1 }).toArray(), transactionRows);
  assert.deepEqual(await Ledger.collection.find({ account: a._id }).sort({ _id: 1 }).toArray(), ledgerRows);
  assert.equal((await service().details({ actor: owner, accountId: String(a._id) })).status, 'CLOSED');
});
test('HTTP lifecycle enforces role, validation, revision conflicts and replay responses', async () => {
  const a = await account();
  const call = (method, path, user, body) => request(app)[method](path).set('Authorization', `Bearer ${token(user)}`).send(body);
  await request(app).post(`/api/accounts/${a._id}/close`).send({}).expect(401);
  await call('patch', `/api/accounts/${a._id}/settings`, other, { nickname: 'Hidden', expectedRevision: 0, idempotencyKey: 'http-hidden' }).expect(404);
  const settings = { nickname: 'HTTP wallet', expectedRevision: 0, idempotencyKey: 'http-setting' };
  const first = await call('patch', `/api/accounts/${a._id}/settings`, owner, settings).expect(200);
  const replay = await call('patch', `/api/accounts/${a._id}/settings`, owner, settings).expect(200);
  assert.equal(replay.body.replayed, true); assert.equal(replay.body.eventId, first.body.eventId);
  await call('patch', `/api/accounts/${a._id}/settings`, owner, { ...settings, nickname: 'Changed' }).expect(409);
  await call('patch', `/api/accounts/${a._id}/settings`, owner, { ...settings, idempotencyKey: 'http-stale' }).expect(409);
  const freeze = { status: 'FROZEN', reason: 'HTTP fictional investigation', expectedRevision: 1, idempotencyKey: 'http-freeze' };
  await call('post', `/api/admin/accounts/${a._id}/state`, owner, freeze).expect(403);
  const frozen = await call('post', `/api/admin/accounts/${a._id}/state`, admin, freeze).expect(200);
  assert.equal(frozen.body.account.status, 'FROZEN');
  await call('get', `/api/admin/accounts/${a._id}`, admin).expect(200);
  await call('post', `/api/accounts/${a._id}/close`, owner, { expectedRevision: 2, idempotencyKey: 'http-frozen-close' }).expect(409);
});
