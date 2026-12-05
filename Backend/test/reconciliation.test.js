const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { startDatabase, stopDatabase } = require('./helpers/database');
const accounts = require('../src/models/account.model');
const transactions = require('../src/models/transaction.model');
const ledger = require('../src/models/ledger.model');
const users = require('../src/models/user.model');
const { reconcile } = require('../src/services/reconciliation.service');
const app = require('../src/app');
const oid = () => new mongoose.Types.ObjectId();
const ids = { system: oid(), customer: oid(), destination: oid(), funding: oid(), transfer: oid(), user: oid() };
before(async () => { process.env.JWT_SECRET = 'reconciliation-test-only-secret'; await startDatabase(); });
after(stopDatabase);
beforeEach(async () => {
  // Raw test-only cleanup intentionally bypasses application journal immutability.
  await accounts.collection.deleteMany({});
  await transactions.collection.deleteMany({});
  await ledger.collection.deleteMany({});
  await users.collection.deleteMany({});
});
async function fixture() {
  await accounts.collection.insertMany([
    { _id: ids.system, user: ids.user, formatVersion: 2, kind: 'system', status: 'ACTIVE', currency: 'INR', balancePaise: -100000 },
    { _id: ids.customer, user: ids.user, formatVersion: 2, kind: 'ordinary', status: 'ACTIVE', currency: 'INR', balancePaise: 75000 },
    { _id: ids.destination, user: ids.user, formatVersion: 2, kind: 'ordinary', status: 'ACTIVE', currency: 'INR', balancePaise: 25000 },
  ]);
  await transactions.collection.insertMany([
    { _id: ids.funding, formatVersion: 2, actor: ids.user, operation: 'funding', fromAccount: ids.system, toAccount: ids.customer, amountPaise: 100000, currency: 'INR', status: 'COMPLETED', idempotencyKey: 'fund', fingerprint: 'fixture' },
    { _id: ids.transfer, formatVersion: 2, actor: ids.user, operation: 'transfer', fromAccount: ids.customer, toAccount: ids.destination, amountPaise: 25000, currency: 'INR', status: 'COMPLETED', idempotencyKey: 'pay', fingerprint: 'fixture' },
  ]);
  await ledger.collection.insertMany([
    { formatVersion: 2, account: ids.system, transaction: ids.funding, type: 'DEBIT', amountPaise: 100000, currency: 'INR' },
    { formatVersion: 2, account: ids.customer, transaction: ids.funding, type: 'CREDIT', amountPaise: 100000, currency: 'INR' },
    { formatVersion: 2, account: ids.customer, transaction: ids.transfer, type: 'DEBIT', amountPaise: 25000, currency: 'INR' },
    { formatVersion: 2, account: ids.destination, transaction: ids.transfer, type: 'CREDIT', amountPaise: 25000, currency: 'INR' },
  ]);
}
async function snapshot() {
  return Promise.all([accounts.collection.find({}).sort({ _id: 1 }).toArray(), transactions.collection.find({}).sort({ _id: 1 }).toArray(), ledger.collection.find({}).sort({ _id: 1 }).toArray()]);
}
function has(report, code) { assert.equal(report.healthy, false); assert(report.issues.some(issue => issue.code === code), `${code}: ${JSON.stringify(report)}`); }
test('empty database reconciles without inventing financial effects', async () => {
  const report = await reconcile();
  assert.equal(report.complete, true); assert.equal(report.healthy, true); assert.deepEqual(report.issues, []);
});
test('funding and transfer pairs reconcile exactly and diagnostics do not mutate records', async () => {
  await fixture(); const before = await snapshot(); const report = await reconcile();
  assert.equal(report.healthy, true); assert.deepEqual(report.counts, { accounts: 3, transactions: 2, ledgerEntries: 4 });
  assert.deepEqual(report.totals, { debitPaise: '125000', creditPaise: '125000' });
  assert.deepEqual(await snapshot(), before);
});
test('missing pair, balance drift and global imbalance are independently reported', async () => {
  await fixture(); await ledger.collection.deleteOne({ transaction: ids.transfer, type: 'CREDIT' });
  const before = await snapshot(); const report = await reconcile();
  has(report, 'LEDGER_PAIR_MISMATCH'); has(report, 'ACCOUNT_BALANCE_MISMATCH'); has(report, 'GLOBAL_LEDGER_IMBALANCE');
  assert.deepEqual(await snapshot(), before);
});
test('duplicate and mismatched account or amount entries fail pair checks', async () => {
  await fixture();
  await ledger.collection.updateOne({ transaction: ids.transfer, type: 'CREDIT' }, { $set: { account: ids.customer, amountPaise: 10 } });
  has(await reconcile(), 'LEDGER_PAIR_MISMATCH');
  const entry = await ledger.collection.findOne({ transaction: ids.transfer, type: 'DEBIT' });
  delete entry._id;
  await assert.rejects(ledger.collection.insertOne({ ...entry }), error => error.code === 11000);
  // A malformed legacy entry bypasses the version-2 partial index and must still be found.
  await ledger.collection.insertOne({ ...entry, formatVersion: 1 });
  has(await reconcile(), 'LEDGER_PAIR_MISMATCH');
});
test('orphan ledger and missing account references are reported', async () => {
  await fixture();
  await ledger.collection.insertOne({ formatVersion: 2, transaction: oid(), account: oid(), amountPaise: 1, type: 'CREDIT', currency: 'INR' });
  const report = await reconcile(); has(report, 'ORPHAN_LEDGER_ENTRY'); has(report, 'MISSING_ACCOUNT');
  await accounts.collection.deleteOne({ _id: ids.destination }); has(await reconcile(), 'MISSING_ACCOUNT');
});
test('legacy records, unsafe money, currency and negative ordinary balances cannot report healthy', async () => {
  await fixture();
  await accounts.collection.updateOne({ _id: ids.customer }, { $set: { balancePaise: -1, currency: 'USD' } });
  await transactions.collection.updateOne({ _id: ids.transfer }, { $set: { amountPaise: 1.25 } });
  await ledger.collection.updateOne({ transaction: ids.transfer, type: 'CREDIT' }, { $set: { amountPaise: Number.MAX_SAFE_INTEGER + 1, currency: 'USD' } });
  await accounts.collection.insertOne({ user: ids.user, amount: 123 });
  await transactions.collection.insertOne({ amount: 123 });
  await ledger.collection.insertOne({ amount: 123 });
  const report = await reconcile(); has(report, 'LEGACY_RECORD'); has(report, 'INVALID_ACCOUNT'); has(report, 'NEGATIVE_BALANCE'); has(report, 'INVALID_TRANSACTION'); has(report, 'INVALID_LEDGER_ENTRY');
});
test('scan cap rejects an incomplete scan instead of certifying a partial result', async () => {
  await fixture();
  const originalStartSession = mongoose.startSession;
  let ended = 0;
  mongoose.startSession = async function (...args) {
    const session = await originalStartSession.apply(this, args), originalEnd = session.endSession.bind(session);
    session.endSession = async function (...endArgs) { ended += 1; return originalEnd(...endArgs); };
    return session;
  };
  try {
    await assert.rejects(reconcile({ limit: 2 }), error => error.status === 503 && error.code === 'RECONCILIATION_LIMIT_EXCEEDED');
    assert.equal(ended, 1);
    assert.equal((await reconcile()).healthy, true);
    assert.equal(ended, 2);
  } finally { mongoose.startSession = originalStartSession; }
});
test('transaction currency, actor ownership and amount ceiling are audited', async () => {
  await fixture();
  for (const invalid of [{ currency: 'USD' }, { actor: oid() }, { amountPaise: 1000000000001 }]) {
    await transactions.collection.updateOne({ _id: ids.transfer }, { $set: invalid });
    has(await reconcile(), 'INVALID_TRANSACTION');
    await transactions.collection.updateOne({ _id: ids.transfer }, { $set: { currency: 'INR', actor: ids.user, amountPaise: 25000 } });
  }
});
test('snapshot stays internally consistent when a separate transaction commits between collection reads', async () => {
  await fixture();
  const originalFind = transactions.collection.find;
  let injected = false;
  transactions.collection.find = function (...args) {
    const cursor = originalFind.apply(this, args), originalToArray = cursor.toArray.bind(cursor);
    cursor.toArray = async () => {
      if (!injected) {
        injected = true;
        const writer = await mongoose.startSession();
        try {
          await writer.withTransaction(async () => {
            await accounts.collection.updateOne({ _id: ids.customer }, { $set: { balancePaise: 70000 } }, { session: writer });
            await accounts.collection.updateOne({ _id: ids.destination }, { $set: { balancePaise: 30000 } }, { session: writer });
            await transactions.collection.updateOne({ _id: ids.transfer }, { $set: { amountPaise: 30000 } }, { session: writer });
            await ledger.collection.updateMany({ transaction: ids.transfer }, { $set: { amountPaise: 30000 } }, { session: writer });
          });
        } finally { await writer.endSession(); }
      }
      return originalToArray();
    };
    return cursor;
  };
  try {
    const report = await reconcile();
    assert.equal(injected, true); assert.equal(report.healthy, true);
    assert.equal(report.totals.debitPaise, '125000');
  } finally { transactions.collection.find = originalFind; }
  const current = await reconcile();
  assert.equal(current.healthy, true); assert.equal(current.totals.debitPaise, '130000');
});
test('system-only reconciliation API refuses anonymous and ordinary users', async () => {
  await fixture();
  const ordinary = oid(), system = oid();
  await users.collection.insertMany([{ _id: ordinary, email: 'ordinary@example.test', name: 'Ordinary', systemUser: false }, { _id: system, email: 'operator@example.test', name: 'Operator', systemUser: true }]);
  const token = id => jwt.sign({ userId: id.toString() }, process.env.JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await request(app).get('/api/reconciliation')).status, 401);
  assert.equal((await request(app).get('/api/reconciliation').set('Authorization', `Bearer ${token(ordinary)}`)).status, 403);
  const result = await request(app).get('/api/reconciliation').set('Authorization', `Bearer ${token(system)}`);
  assert.equal(result.status, 200); assert.equal(result.body.healthy, true);
});
