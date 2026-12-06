const {test}=require('node:test'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
test('observed processor preserves receipt results and errors even when every observer throws',async()=>{
 const {createObservedProcessor}=require('../src/workers/queue');let calls=0;
 const telemetry={setWorkerActive:()=>{throw new Error('observer');},observeWorker:()=>{throw new Error('observer');}};
 const run=createObservedProcessor({processor:async()=>{calls++;return{replayed:false,notificationCount:2};},telemetry});
 assert.deepEqual(await run({data:{eventId:'financial-'+'a'.repeat(24)},opts:{attempts:5},attemptsMade:0}),{replayed:false,notificationCount:2});assert.equal(calls,1);
 const expected=new Error('synthetic receipt failure'),failed=createObservedProcessor({processor:async()=>{throw expected;},telemetry});
 await assert.rejects(failed({data:{eventId:'financial-'+'a'.repeat(24)},opts:{attempts:5},attemptsMade:0}),error=>error===expected);
});
test('worker attempt telemetry has bounded results/duration and active count always returns to zero',async()=>{
 const {createObservedProcessor}=require('../src/workers/queue'),active=[],outcomes=[];
 const telemetry={setWorkerActive:value=>active.push(value),observeWorker:value=>outcomes.push(value)};
 const run=createObservedProcessor({processor:async()=>({done:true}),telemetry});await run({data:{eventId:'financial-'+'b'.repeat(24)}});
 const fail=createObservedProcessor({processor:async()=>{throw new Error('private raw error');},telemetry});
 for(const attemptsMade of [0,4])await assert.rejects(fail({data:{eventId:'financial-'+'b'.repeat(24)},opts:{attempts:5},attemptsMade}));
 await assert.rejects(run({data:{eventId:'private-invalid-id',password:'private'}}),/INVALID_JOB/);
 assert.deepEqual(outcomes.map(o=>o.outcome),['completed','retry','terminal','error']);assert.ok(outcomes.every(o=>o.durationSeconds>=0));assert.equal(active.at(-1),0);
 assert.equal(JSON.stringify(outcomes).includes('private'),false);
});
test('single relay reconciliation scheduler prevents overlapping scans and marks failures unknown',async()=>{
 const {createReconciliationScheduler}=require('../src/workers/runtime');
 let release,calls=0;const gate=new Promise(resolve=>release=resolve),results=[];
 const schedule=createReconciliationScheduler({intervalMs:10,run:async()=>{calls++;await gate;return{healthy:true,issues:[]};},telemetry:{recordReconciliation:result=>results.push(result)}});
 const first=schedule.tick();await delay(5);await schedule.tick();assert.equal(calls,1);release();await first;assert.equal(results[0].healthy,true);await schedule.close();
 const failed=createReconciliationScheduler({run:async()=>{throw new Error('private database endpoint');},telemetry:{recordReconciliation:result=>results.push(result)}});await failed.tick();assert.equal(results.at(-1),null);await failed.close();
});
test('relay dispatch/retry outcomes survive failed observers and use no identifier metric labels',async()=>{
 const service=require('../src/services/outbox.service'),{createRelay}=require('../src/workers/relay'),original={leaseEvent:service.leaseEvent,markDispatched:service.markDispatched,recordDispatchFailure:service.recordDispatchFailure},observed=[];
 service.leaseEvent=async()=>({eventId:'financial-'+'e'.repeat(24)});service.markDispatched=async()=>true;service.recordDispatchFailure=async()=>true;
 try{
  const telemetry={observeRelay:value=>observed.push(value),relayHeartbeat:()=>{throw new Error('observer failure');}};
  const success=createRelay({queue:{add:async()=>{}},telemetry});assert.equal((await success.tick()).status,'dispatched');await success.close();
  const retry=createRelay({queue:{add:async()=>{throw new Error('private store error');}},telemetry,log:()=>{throw new Error('log sink failure');}});assert.equal((await retry.tick()).status,'retry');await retry.close();
  assert.deepEqual(observed,[{outcome:'dispatched'},{outcome:'retry'}]);assert.equal(JSON.stringify(observed).includes('financial-'),false);
 }finally{Object.assign(service,original);}
});
test('operational collector reads actual owned outbox state without writes and leaves unavailable sources unknown',async()=>{
 const {startDatabase,stopDatabase}=require('./helpers/database'),Outbox=require('../src/models/outbox.model'),mongoose=require('mongoose');
 const service=require('../src/services/outbox.service');await startDatabase();
 try{
  await Outbox.init();const now=new Date(),createdAt=new Date(now.getTime()-5000);
  await Outbox.create([{eventId:'financial-'+'c'.repeat(24),transaction:new mongoose.Types.ObjectId(),operation:'transfer',recipients:[new mongoose.Types.ObjectId()],createdAt},{eventId:'financial-'+'d'.repeat(24),transaction:new mongoose.Types.ObjectId(),operation:'funding',recipients:[new mongoose.Types.ObjectId()],status:'completed'}]);
  const before=await Outbox.find().lean();const result=await service.collectOperationalState({now,queue:{getJobCounts:async()=>({waiting:2,active:0,delayed:1,failed:0,completed:1,paused:0})}});
  assert.deepEqual(result.outbox,{pending:1,dispatched:0,completed:1,failed:0});assert.ok(result.oldestPendingAgeSeconds>=4);assert.equal(result.queue.waiting,2);assert.deepEqual(await Outbox.find().lean(),before);
  const failed=await service.collectOperationalState({queue:{getJobCounts:async()=>{throw new Error('redis://private-password@endpoint');}}});assert.equal(failed.queue,null);assert.equal(failed.outbox.pending,1);assert.equal(JSON.stringify(failed).includes('private-password'),false);
  await mongoose.disconnect();const down=await service.collectOperationalState({queue:{getJobCounts:async()=>{throw new Error('unavailable');}}});assert.equal(down.outbox,null);assert.equal(down.queue,null);
 }finally{await stopDatabase();}
});
