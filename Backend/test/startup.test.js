const { test } = require('node:test');
const assert = require('node:assert/strict');
const { start, validateConfiguration } = require('../src/config/startup');
const env = { JWT_SECRET: 's'.repeat(32), MONGODB_URI: 'mongodb://127.0.0.1:27017/fictional', PORT: '3000' };
test('startup rejects missing or weak secrets, database configuration and invalid ports', () => {
  for (const value of [{ ...env, JWT_SECRET: '' }, { ...env, JWT_SECRET: 'short' }, { ...env, MONGODB_URI: '' }, { ...env, PORT: 'invalid' }, { ...env, PORT: '0' }]) {
    assert.throws(() => validateConfiguration(value));
  }
  assert.equal(validateConfiguration(env).port, 3000);
});
test('startup waits for database and indexes before exposing HTTP', async () => {
  const order = [];
  await start({ env, connect: async () => { order.push('database'); }, initializeModels: async () => { order.push('indexes'); }, listen: async port => { assert.equal(port, 3000); order.push('listen'); } });
  assert.deepEqual(order, ['database', 'indexes', 'listen']);
});
test('startup never listens after configuration, connection or index readiness failure', async () => {
  for (const failAt of ['configuration', 'database', 'indexes']) {
    let listening = false;
    await assert.rejects(start({ env: failAt === 'configuration' ? { ...env, JWT_SECRET: '' } : env,
      connect: async () => { if (failAt === 'database') throw new Error('database unavailable'); },
      initializeModels: async () => { if (failAt === 'indexes') throw new Error('index unavailable'); },
      listen: async () => { listening = true; },
    }));
    assert.equal(listening, false);
  }
});
