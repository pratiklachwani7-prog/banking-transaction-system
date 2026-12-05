const mongoose = require('mongoose');
const User = require('../src/models/user.model');
const Account = require('../src/models/account.model');
const Transaction = require('../src/models/transaction.model');
const Ledger = require('../src/models/ledger.model');
function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('A 12-character minimum, 72-byte maximum fictional issuer password is required');
}
function validateBootstrapConfiguration(env) {
  if (env.FICTIONAL_BOOTSTRAP !== 'YES') throw new Error('Explicit fictional bootstrap opt-in required');
  validatePassword(env.FICTIONAL_ISSUER_PASSWORD);
  let parsed;
  try { parsed = new URL(env.FICTIONAL_BOOTSTRAP_URI); } catch { throw new Error('A dedicated fictional bootstrap URI is required'); }
  const database = decodeURIComponent(parsed.pathname.slice(1));
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) || !/^[A-Za-z0-9_-]+_simulation_v2$/.test(database)) throw new Error('Use a new database name ending _simulation_v2');
  return { uri: env.FICTIONAL_BOOTSTRAP_URI, password: env.FICTIONAL_ISSUER_PASSWORD };
}
async function bootstrap(connection, { confirm, password } = {}) {
  if (confirm !== 'YES') throw new Error('Explicit fictional bootstrap opt-in required');
  validatePassword(password);
  const definitions = [User, Account, Transaction, Ledger];
  const [users, accounts, transactions, ledger] = definitions.map(model => connection.models[model.modelName] || connection.model(model.modelName, model.schema));
  await Promise.all([users, accounts, transactions, ledger].map(model => model.init()));
  const session = await connection.startSession();
  try {
    return await session.withTransaction(async () => {
      for (const model of [users, accounts, transactions, ledger]) {
        if (await model.exists({}).session(session)) throw new Error('Bootstrap requires an empty database; existing records were preserved');
      }
      const [issuer] = await users.create([{ name: 'Fictional System Issuer', email: 'issuer@example.test', password, systemUser: true }], { session });
      const [account] = await accounts.create([{ user: issuer._id, kind: 'system', formatVersion: 2, balancePaise: 0, currency: 'INR' }], { session });
      return { accountId: String(account._id), email: issuer.email };
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 60000 });
  } finally { await session.endSession(); }
}
async function main() {
  // This CLI deliberately never reads the application .env or MONGODB_URI.
  try {
    const config = validateBootstrapConfiguration(process.env);
    await mongoose.connect(config.uri, { serverSelectionTimeoutMS: 10000 });
    const result = await bootstrap(mongoose.connection, { confirm: process.env.FICTIONAL_BOOTSTRAP, password: config.password });
    console.log(JSON.stringify(result));
  } catch {
    console.error('Fictional bootstrap failed: check explicit opt-in, dedicated empty database, password and replica-set readiness');
    process.exitCode = 1;
  } finally { await mongoose.disconnect(); }
}
if (require.main === module) main();
module.exports = { bootstrap, validateBootstrapConfiguration };
