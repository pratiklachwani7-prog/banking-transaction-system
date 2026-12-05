const {test}=require('node:test');const assert=require('node:assert/strict');
let limiter;test('rate-limit configuration validates explicit modes and configured secrets',()=>{
 limiter=require('../src/middleware/auth-rate-limit');
 assert.equal(limiter.configuration({NODE_ENV:'test'}).mode,'disabled');
 assert.throws(()=>limiter.configuration({NODE_ENV:'production'}));
 assert.throws(()=>limiter.configuration({AUTH_RATE_LIMIT_MODE:'redis',REDIS_URL:'http://bad',JWT_SECRET:'x'.repeat(32)}));
 assert.equal(limiter.configuration({AUTH_RATE_LIMIT_MODE:'redis',REDIS_URL:'redis://127.0.0.1:6379',JWT_SECRET:'x'.repeat(32)}).mode,'redis');
});
function response(){return{statusCode:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}};}
test('disabled limiter never claims store enforcement and configured store failure is fail-safe',async()=>{
 let proceeded=0;const req={ip:'127.0.0.1',body:{email:'fictional@example.test'}};
 await limiter.createAuthRateLimit({mode:'disabled'})(req,response(),()=>proceeded++);assert.equal(proceeded,1);
 const failed=limiter.createAuthRateLimit({mode:'redis',secret:'x'.repeat(32),client:{eval:async()=>{throw new Error('private redis host');}},limit:2,windowMs:1000});
 const res=response();await failed(req,res,()=>assert.fail('Unavailable configured store must not allow authentication'));
 assert.equal(res.statusCode,503);assert.equal(res.body.code,'AUTH_RATE_LIMIT_UNAVAILABLE');assert.equal(JSON.stringify(res.body).includes('private'),false);
});
test('key derivation hides raw identity and separates global IP from normalized email counters',()=>{
 const keys=limiter.identityKeys({ip:'127.0.0.1',email:' Fictional@Example.test ',secret:'x'.repeat(32),prefix:'test-auth'});
 assert.equal(keys.length,2);assert.ok(keys.every(key=>!key.includes('127.0.0.1')&&!key.toLowerCase().includes('fictional')));
 assert.deepEqual(keys,limiter.identityKeys({ip:'127.0.0.1',email:'fictional@example.test',secret:'x'.repeat(32),prefix:'test-auth'}));
 assert.notDeepEqual(keys,limiter.identityKeys({ip:'127.0.0.1',email:'fictional@example.test',secret:'y'.repeat(32),prefix:'test-auth'}));
});
test('store decision maps to bounded429 feedback; response adaptation is not realRedis acceptance',async()=>{
 const middleware=limiter.createAuthRateLimit({mode:'redis',secret:'x'.repeat(32),client:{eval:async()=>[0,3,1200]},limit:2,windowMs:1000});
 const res=response();await middleware({ip:'127.0.0.1',body:{email:'x@example.test'}},res,()=>assert.fail('Expected rate limit'));
 assert.equal(res.statusCode,429);assert.equal(res.headers['Retry-After'],'2');assert.equal(res.body.code,'AUTH_RATE_LIMITED');
});
