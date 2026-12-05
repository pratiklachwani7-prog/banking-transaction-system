const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const mongoose=require('mongoose'),http=require('supertest'),express=require('express');
const {startRedis}=require('../helpers/redis');const {startDatabase,stopDatabase}=require('../helpers/database');
const Account=require('../../src/models/account.model'),Outbox=require('../../src/models/outbox.model'),Notification=require('../../src/models/notification.model');
const outbox=require('../../src/services/outbox.service');const {createAuthRateLimit}=require('../../src/middleware/auth-rate-limit');
const {createRedisConnection,closeRedis}=require('../../src/config/redis');
const {createQueue,createWorker}=require('../../src/workers/queue');const {createRelay}=require('../../src/workers/relay');
let redis,databaseStarted=false,queue,worker,workerConnection,prefix;
before(async()=>{redis=await startRedis();await startDatabase();databaseStarted=true;await outbox.initializeOutbox();});
after(async()=>{await worker?.close();await queue?.close();await closeRedis(workerConnection);if(databaseStarted)await stopDatabase();await redis?.stop();});
beforeEach(async()=>{
 await worker?.close();await queue?.close();await closeRedis(workerConnection);worker=null;queue=null;workerConnection=null;
 for(const model of[Account,Outbox,Notification])await model.collection.deleteMany({});
 prefix=`test-${randomUUID()}`;
});
async function event(){const owner=new mongoose.Types.ObjectId();const a=await Account.create({user:owner,kind:'ordinary',formatVersion:2,balancePaise:0,currency:'INR'}),b=await Account.create({user:new mongoose.Types.ObjectId(),kind:'ordinary',formatVersion:2,balancePaise:0,currency:'INR'});const session=await mongoose.startSession();try{return await session.withTransaction(()=>outbox.appendFinancialOutbox({transaction:{_id:new mongoose.Types.ObjectId(),operation:'transfer',fromAccount:a._id,toAccount:b._id},session}));}finally{await session.endSession();}}
async function waitFor(predicate,ms=10000){const deadline=Date.now()+ms;while(Date.now()<deadline){if(await predicate())return;await delay(20);}throw new Error('Real worker acceptance deadline exceeded');}
async function queueAndWorker(processor){queue=createQueue({connection:redis.client,prefix});await queue.waitUntilReady();workerConnection=createRedisConnection({url:redis.url,role:'worker'});await workerConnection.connect();worker=createWorker({connection:workerConnection,prefix,...(processor?{processor}:{})});await worker.waitUntilReady();}
test('real Redis Lua limits simultaneous authentication attempts, expires and rejects unavailable store',async()=>{
 const api=express();api.use(express.json());api.post('/login',createAuthRateLimit({mode:'redis',client:redis.client,secret:'x'.repeat(32),prefix,limit:3,windowMs:1000}),(req,res)=>res.json({ok:true}));
 const results=await Promise.all(Array.from({length:20},()=>http(api).post('/login').send({email:'rate-limit@example.test'})));
 assert.equal(results.filter(r=>r.status===200).length,3);assert.equal(results.filter(r=>r.status===429).length,17);
 await delay(1050);assert.equal((await http(api).post('/login').send({email:'rate-limit@example.test'})).status,200);
 const failing=createRedisConnection({url:redis.url});await failing.connect();await closeRedis(failing);
 const unavailable=express();unavailable.use(createAuthRateLimit({mode:'redis',client:failing,secret:'x'.repeat(32)}));
 assert.equal((await http(unavailable).get('/')).status,503);
});
test('configured real Redis limiter protects the mounted application login and fails closed after connection shutdown',async()=>{
 const {setupAuthRateLimit}=require('../../src/services/auth-rate-limit.service'),app=require('../../src/app');
 const previous=app.locals.authRateLimit;
 const limiter=await setupAuthRateLimit({AUTH_RATE_LIMIT_MODE:'redis',REDIS_URL:redis.url,REDIS_KEY_PREFIX:prefix,AUTH_RATE_LIMIT_MAX:'1',AUTH_RATE_LIMIT_WINDOW_MS:'1000',AUTH_RATE_LIMIT_SECRET:'x'.repeat(32)});
 app.locals.authRateLimit=limiter.middleware;
 try{
  await http(app).post('/api/auth/login').send({email:'unknown-real-limiter@example.test',password:'fictional-password'}).expect(401);
  const limited=await http(app).post('/api/auth/login').send({email:'unknown-real-limiter@example.test',password:'fictional-password'}).expect(429);
  assert.equal(limited.body.code,'AUTH_RATE_LIMITED');assert.ok(Number(limited.headers['retry-after'])>=1);
  await limiter.close();
  const unavailable=await http(app).post('/api/auth/login').send({email:'unknown-real-limiter@example.test',password:'fictional-password'}).expect(503);
  assert.equal(unavailable.body.code,'AUTH_RATE_LIMIT_UNAVAILABLE');
 }finally{app.locals.authRateLimit=previous;await limiter.close();}
});
test('real BullMQ relays a stable job, processes one Mongo notification effect and suppresses duplicate jobs',async()=>{
 const row=await event();await queueAndWorker();const relay=createRelay({queue});await relay.tick();
 await waitFor(async()=>(await Outbox.findOne({eventId:row.eventId})).status==='completed');
 await queue.add('financial-notification',{eventId:row.eventId},{jobId:row.eventId});
 await delay(100);assert.equal(await Notification.countDocuments({eventId:row.eventId}),2);
 assert.equal((await outbox.deliverEvent(row.eventId)).replayed,true);await relay.close();
});
test('durable Mongo dispatched intent recovers when its owned Redis queue is lost before processing',async()=>{
 const row=await event();queue=createQueue({connection:redis.client,prefix});await queue.waitUntilReady();
 const relay=createRelay({queue,recoveryMs:20});await relay.tick();assert.equal((await Outbox.findOne()).status,'dispatched');
 await queue.obliterate({force:true}); // Only this test's random queue prefix on its owned Redis process.
 await delay(25);await relay.tick();
 workerConnection=createRedisConnection({url:redis.url,role:'worker'});await workerConnection.connect();worker=createWorker({connection:workerConnection,prefix});await worker.waitUntilReady();
 await waitFor(async()=>(await Outbox.findOne({eventId:row.eventId})).status==='completed');assert.equal(await Notification.countDocuments(),2);await relay.close();
});
test('actual job retries and terminal failed-job handling preserve financial intent and one receipt effect',async()=>{
 const row=await event();let calls=0;await queueAndWorker(async id=>{if(calls++===0)throw new Error('synthetic temporary failure');return outbox.deliverEvent(id);});
 await queue.add('financial-notification',{eventId:row.eventId},{jobId:row.eventId,attempts:3,backoff:{type:'fixed',delay:20}});
 await waitFor(async()=>(await Outbox.findOne({eventId:row.eventId})).status==='completed');assert.equal(calls,2);assert.equal(await Notification.countDocuments(),2);
 await worker.close();await closeRedis(workerConnection);workerConnection=createRedisConnection({url:redis.url,role:'worker'});await workerConnection.connect();worker=createWorker({connection:workerConnection,prefix,processor:async()=>{throw new Error('synthetic permanent failure');}});await worker.waitUntilReady();
 const failed=await event();await queue.add('financial-notification',{eventId:failed.eventId},{jobId:failed.eventId,attempts:2,backoff:{type:'fixed',delay:20}});
 await waitFor(async()=>(await Outbox.findOne({eventId:failed.eventId})).status==='failed');
 assert.equal(await Notification.countDocuments({eventId:failed.eventId}),0);assert.equal((await queue.getJob(failed.eventId)).attemptsMade,2);
});

test('failure after Mongo notification commit but before queue acknowledgement replays one durable effect',async()=>{
 const row=await event();let calls=0;
 await queueAndWorker(async id=>{const result=await outbox.deliverEvent(id);if(calls++===0)throw new Error('synthetic acknowledgement gap');return result;});
 await queue.add('financial-notification',{eventId:row.eventId},{jobId:row.eventId,attempts:3,backoff:{type:'fixed',delay:20}});
 await waitFor(async()=>await(await queue.getJob(row.eventId)).getState()==='completed');
 assert.equal(calls,2);assert.equal(await Notification.countDocuments({eventId:row.eventId}),2);
 const completed=await Outbox.findOne({eventId:row.eventId});assert.equal(completed.status,'completed');assert.equal(completed.processingAttempts,1);
});
test('an abandoned real worker lock is reclaimed by a replacement worker and shutdown closes cleanly',async()=>{
 const row=await event();queue=createQueue({connection:redis.client,prefix});await queue.waitUntilReady();
 workerConnection=createRedisConnection({url:redis.url,role:'worker'});await workerConnection.connect();
 let started=false,release;const abandoned=new Promise(resolve=>{release=resolve;});
 worker=createWorker({connection:workerConnection,prefix,lockDuration:500,stalledInterval:200,maxStalledCount:2,processor:async()=>{started=true;await abandoned;}});await worker.waitUntilReady();
 await queue.add('financial-notification',{eventId:row.eventId},{jobId:row.eventId});await waitFor(async()=>started);
 await worker.close(true);await closeRedis(workerConnection);
 workerConnection=createRedisConnection({url:redis.url,role:'worker'});await workerConnection.connect();
 worker=createWorker({connection:workerConnection,prefix,lockDuration:500,stalledInterval:200,maxStalledCount:2});await worker.waitUntilReady();
 try{await waitFor(async()=>(await Outbox.findOne({eventId:row.eventId})).status==='completed');assert.equal(await Notification.countDocuments({eventId:row.eventId}),2);await worker.close();worker=null;}
 finally{release();}
});

test('long-lived producer and mounted authentication recover after an actual owned Redis restart',async()=>{
 const {setupAuthRateLimit}=require('../../src/services/auth-rate-limit.service'),app=require('../../src/app');
 const previous=app.locals.authRateLimit;
 const limiter=await setupAuthRateLimit({AUTH_RATE_LIMIT_MODE:'redis',REDIS_URL:redis.url,REDIS_KEY_PREFIX:prefix,AUTH_RATE_LIMIT_MAX:'10',AUTH_RATE_LIMIT_SECRET:'x'.repeat(32)});
 app.locals.authRateLimit=limiter.middleware;
 queue=createQueue({connection:redis.client,prefix});await queue.waitUntilReady();const row=await event(),relay=createRelay({queue});
 try{
  const restarting=redis.restart({downtimeMs:3000});await delay(1500);
  const unavailable=await http(app).post('/api/auth/login').send({email:'restart@example.test',password:'fictional-password'}).expect(503);
  assert.equal(unavailable.body.code,'AUTH_RATE_LIMIT_UNAVAILABLE');await restarting;
  await waitFor(async()=>{try{return await redis.client.ping()==='PONG';}catch{return false;}},10000);
  await waitFor(async()=>(await http(app).post('/api/auth/login').send({email:'restart@example.test',password:'fictional-password'})).status===401,10000);
  await relay.tick();assert.equal((await Outbox.findOne({eventId:row.eventId})).status,'dispatched');
 }finally{await relay.close();app.locals.authRateLimit=previous;await limiter.close();}
});

test('configured limiter startup rejects an actually unavailable owned Redis endpoint without leaking its address',async()=>{
 const {setupAuthRateLimit}=require('../../src/services/auth-rate-limit.service');
 await queue?.close();queue=null;await redis.stop();
 await assert.rejects(setupAuthRateLimit({AUTH_RATE_LIMIT_MODE:'redis',REDIS_URL:redis.url,AUTH_RATE_LIMIT_SECRET:'x'.repeat(32)}),error=>{
  assert.equal(error.code,'AUTH_RATE_LIMIT_UNAVAILABLE');assert.equal(error.message.includes(String(redis.port)),false);return true;
 });
});
