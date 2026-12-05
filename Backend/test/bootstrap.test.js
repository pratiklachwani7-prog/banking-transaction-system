const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { startDatabase, stopDatabase } = require('./helpers/database');
const { bootstrap, validateBootstrapConfiguration } = require('../scripts/bootstrap-fictional');
const users = require('../src/models/user.model');
const accounts = require('../src/models/account.model');
const transactions = require('../src/models/transaction.model');
const ledger = require('../src/models/ledger.model');
before(startDatabase);
after(stopDatabase);
const password = 'fictional-bootstrap-password';
test('CLI requires explicit opt-in, separate fresh simulation database and valid password', () => {
  const valid = { FICTIONAL_BOOTSTRAP: 'YES', FICTIONAL_BOOTSTRAP_URI: 'mongodb://127.0.0.1:27017/example_simulation_v2', FICTIONAL_ISSUER_PASSWORD: password };
  assert.equal(validateBootstrapConfiguration(valid).uri, valid.FICTIONAL_BOOTSTRAP_URI);
  for (const invalid of [{FICTIONAL_BOOTSTRAP: ''}, {FICTIONAL_BOOTSTRAP_URI: 'mongodb://127.0.0.1:27017/existing'}, {FICTIONAL_ISSUER_PASSWORD: 'short'}, {FICTIONAL_ISSUER_PASSWORD: 'x'.repeat(73)}]) {
    assert.throws(() => validateBootstrapConfiguration({...valid, ...invalid}));
  }
});
test('trusted bootstrap rejects missing confirmation before creating any data', async () => {
  await assert.rejects(bootstrap(mongoose.connection, {password}));
  assert.equal(await users.countDocuments(), 0);
});
test('trusted bootstrap commits one fictional system issuer with zero balance and refuses occupied databases', async () => {
  const result = await bootstrap(mongoose.connection, {confirm: 'YES', password});
  assert.equal(result.email, 'issuer@example.test');
  const issuer = await users.findOne({email: result.email}).select('+systemUser +password');
  assert.equal(issuer.systemUser, true); assert.equal(await issuer.comparePassword(password), true);
  const account = await accounts.findById(result.accountId).lean();
  assert.equal(account.kind, 'system'); assert.equal(account.formatVersion, 2); assert.equal(account.balancePaise, 0);
  assert.equal(String(account.user), String(issuer._id));
  assert.deepEqual(Object.keys(result).sort(), ['accountId', 'email']);
  await assert.rejects(bootstrap(mongoose.connection, {confirm: 'YES', password}), /empty/i);
  assert.deepEqual(await Promise.all([users.countDocuments(), accounts.countDocuments(), transactions.countDocuments(), ledger.countDocuments()]), [1, 1, 0, 0]);
});
