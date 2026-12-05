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
test('startup attaches configured abuse protection before listening and closes it if listen fails',async()=>{
 const order=[],middleware=()=>{},app={locals:{}};
 const options={env,app,connect:async()=>order.push('database'),initializeModels:async()=>order.push('indexes'),
  setupAuthRateLimit:async()=>{order.push('limiter');return{middleware,close:async()=>order.push('limiter-close')};},
  listen:async()=>{assert.equal(app.locals.authRateLimit,middleware);order.push('listen');throw new Error('Synthetic port occupied');}};
 await assert.rejects(start(options),/Synthetic port occupied/);
 assert.deepEqual(order,['database','indexes','limiter','listen','limiter-close']);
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

test('startup never exposes HTTP when configured abuse protection cannot initialize',async()=>{
 let listening=false;
 await assert.rejects(start({env,app:{locals:{}},connect:async()=>{},initializeModels:async()=>{},
  setupAuthRateLimit:async()=>{throw Object.assign(new Error('Configured authentication rate-limit store is unavailable'),{code:'AUTH_RATE_LIMIT_UNAVAILABLE'});},
  listen:async()=>{listening=true;}}),{code:'AUTH_RATE_LIMIT_UNAVAILABLE'});
 assert.equal(listening,false);
});
