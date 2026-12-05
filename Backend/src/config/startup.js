function validateConfiguration(env) {
  if (typeof env.JWT_SECRET !== 'string' || Buffer.byteLength(env.JWT_SECRET, 'utf8') < 32) throw new Error('JWT secret must contain at least 32 bytes');
  if (typeof env.MONGODB_URI !== 'string' || !/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI)) throw new Error('MongoDB URI required');
  const rawPort = env.PORT || '3000';
  if (!/^\d+$/.test(String(rawPort))) throw new Error('Invalid port');
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  return { port };
}
async function initializeModels() {
  const models = ['user', 'account', 'transaction', 'ledger', 'backlist', 'audit'].map(name => require(`../models/${name}.model`));
  await Promise.all(models.map(model => model.init()));
}
function listen(port) {
  return new Promise((resolve, reject) => {
    const server = require('../app').listen(port, () => resolve(server));
    server.once('error', reject);
  });
}
async function start(options = {}) {
  const env = options.env || process.env;
  const config = validateConfiguration(env);
  await (options.connect || require('./db'))(env.MONGODB_URI);
  await (options.initializeModels || initializeModels)();
  return (options.listen || listen)(config.port);
}
module.exports = { start, validateConfiguration };
