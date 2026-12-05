// Private child process for the benchmark runner. It never loads .env or an application URI.
const { randomBytes } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { startDatabase, stopDatabase } = require('../test/helpers/database');
const mongoose = require('mongoose');
const User = require('../src/models/user.model');
const Account = require('../src/models/account.model');
const Transaction = require('../src/models/transaction.model');
const Ledger = require('../src/models/ledger.model');
const Audit = require('../src/models/audit.model');
const financial = require('../src/services/transaction.service');
const { reconcile } = require('../src/services/reconciliation.service');
const jwt = require('jsonwebtoken');
let listener, activeFinancial = 0, rssPeak = 0, timer, beforeTransactions, owner, accounts;
let savedTransactionFind, queryCounts;
const originalExecute = financial.execute;
financial.execute = async (...args) => {
  activeFinancial++;
  try { return await originalExecute(...args); } finally { activeFinancial--; }
};
function stages(node, result = []) {
  if (!node || typeof node !== 'object') return result;
  if (node.stage) result.push(node.stage);
  for (const value of Object.values(node)) if (value && typeof value === 'object') stages(value, result);
  return result;
}
async function start(options) {
  if (listener) throw new Error('Benchmark server already started');
  delete process.env.MONGODB_URI;
  process.env.JWT_SECRET = randomBytes(48).toString('hex');
  process.env.NODE_ENV = 'test';
  await startDatabase();
  await Promise.all([User, Account, Transaction, Ledger, Audit].map(model => model.init()));
  owner = await User.create({ name: 'Fictional Benchmark User', email: 'benchmark@example.test', password: 'fictional-benchmark-password' });
  const issuer = await User.create({ name: 'Fictional Benchmark Issuer', email: 'benchmark-issuer@example.test', password: 'fictional-benchmark-password', systemUser: true });
  const makeAccount = user => Account.create({ user: user._id, kind: 'ordinary', formatVersion: 2, balancePaise: 0, currency: 'INR' });
  const source = await Account.create({ user: issuer._id, kind: 'system', formatVersion: 2, balancePaise: 0, currency: 'INR' });
  process.env.SYSTEM_ACCOUNT_ID = String(source._id);
  const a = await makeAccount(owner), b = await makeAccount(owner), empty = await makeAccount(owner);
  accounts = { a: String(a._id), b: String(b._id), empty: String(empty._id) };
  for (const destination of [a, b]) await originalExecute({ actor: issuer, operation: 'funding', input: { toAccount: String(destination._id), amountPaise: 100000000, idempotencyKey: `benchmark-funding-${destination._id}` } });
  for (let index = 0; index < options.seedTransfers; index++) await originalExecute({ actor: owner, operation: 'transfer', input: {
    fromAccount: index % 2 ? accounts.b : accounts.a, toAccount: index % 2 ? accounts.a : accounts.b,
    amountPaise: 1, idempotencyKey: `benchmark-seed-${index}`,
  } });
  const app = require('../src/app');
  listener = await new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
    server.once('error', reject);
  });
  timer = setInterval(() => { rssPeak = Math.max(rssPeak, process.memoryUsage().rss); }, 100);
  timer.unref();
  return {
    url: `http://127.0.0.1:${listener.address().port}`,
    credential: jwt.sign({ userId: String(owner._id) }, process.env.JWT_SECRET, { expiresIn: '1h' }),
    accounts,
    fixture: { seedTransfers: options.seedTransfers, users: 2, accounts: 4, initialTransactions: options.seedTransfers + 2 },
    databaseVersion: (await mongoose.connection.db.admin().serverInfo()).version,
    pool: { maxPoolSize: mongoose.connection.getClient().options.maxPoolSize, minPoolSize: mongoose.connection.getClient().options.minPoolSize },
  };
}
async function profile() {
  const explain = async filter => {
    const stats = await Transaction.find(filter).sort({ createdAt: -1, _id: -1 }).limit(25).explain('executionStats');
    return { returned: stats.executionStats.nReturned, keysExamined: stats.executionStats.totalKeysExamined,
      documentsExamined: stats.executionStats.totalDocsExamined, stages: [...new Set(stages(stats.queryPlanner.winningPlan))] };
  };
  return { historyOutgoing: await explain({ fromAccount: accounts.a, createdAt: { $lte: new Date() } }),
    adminChronological: await explain({ createdAt: { $lte: new Date() } }) };
}
async function begin() {
  beforeTransactions = await Transaction.countDocuments();
  rssPeak = process.memoryUsage().rss;
  return { cpu: process.cpuUsage(), at: performance.now() };
}
function beginQueryProfile() {
  if (savedTransactionFind) throw new Error('A query profile is already active');
  queryCounts = { transactionFindCalls: 0, emptyReversalLookups: 0 };
  savedTransactionFind = Transaction.collection.find;
  Transaction.collection.find = function (filter, ...args) {
    queryCounts.transactionFindCalls++;
    if (filter?.operation === 'reversal' && Array.isArray(filter.reversalOf?.$in) && filter.reversalOf.$in.length === 0) queryCounts.emptyReversalLookups++;
    return savedTransactionFind.call(this, filter, ...args);
  };
  return true;
}
function endQueryProfile() {
  if (!savedTransactionFind) throw new Error('No query profile is active');
  Transaction.collection.find = savedTransactionFind;
  savedTransactionFind = null;
  return queryCounts;
}
async function finish() {
  const deadline = performance.now() + 65000;
  while (activeFinancial && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  if (activeFinancial) throw new Error('Financial requests did not settle within the benchmark drain limit');
  const cpu = process.cpuUsage(), at = performance.now(), rssPeakBytes = Math.max(rssPeak, process.memoryUsage().rss);
  // The runner caps requests; 50k is the reconciliation service's supported bounded ceiling.
  const report = await reconcile({ limit: 50000 });
  const committedTransfers = await Transaction.countDocuments() - beforeTransactions;
  return {
    cpu, at, rssPeakBytes,
    financial: { healthy: report.healthy, issueCodes: [...new Set(report.issues.map(issue => issue.code))], negativeOrdinaryAccounts: await Account.countDocuments({ kind: 'ordinary', balancePaise: { $lt: 0 } }), committedTransfers },
    counts: report.counts,
  };
}
async function stop() {
  clearInterval(timer);
  if (listener) await new Promise(resolve => listener.close(resolve));
  await stopDatabase();
}
process.on('message', async message => {
  try {
    let result;
    if (message.type === 'start') result = await start(message.options);
    else if (message.type === 'profile') result = await profile();
    else if (message.type === 'beginQueryProfile') result = beginQueryProfile();
    else if (message.type === 'endQueryProfile') result = endQueryProfile();
    else if (message.type === 'begin') result = await begin();
    else if (message.type === 'finish') result = await finish();
    else if (message.type === 'stop') { await stop(); result = true; }
    else throw new Error('Invalid benchmark child operation');
    process.send?.({ id: message.id, result });
    if (message.type === 'stop') setImmediate(() => process.exit(0));
  } catch { process.send?.({ id: message.id, error: 'Owned benchmark child operation failed' }); }
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop().finally(() => process.exit(0)); });
