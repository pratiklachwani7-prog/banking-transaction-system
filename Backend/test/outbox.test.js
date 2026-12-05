const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const mongoose=require('mongoose');
const {startDatabase,stopDatabase}=require('./helpers/database');
const Account=require('../src/models/account.model');
let service,Outbox,Notification,transaction,alice,bob;
before(async()=>{await startDatabase();service=require('../src/services/outbox.service');Outbox=require('../src/models/outbox.model');Notification=require('../src/models/notification.model');await service.initializeOutbox();});
after(stopDatabase);
beforeEach(async()=>{
 for(const m of [Account,Outbox,Notification])await m.collection.deleteMany({});
 alice=new mongoose.Types.ObjectId();bob=new mongoose.Types.ObjectId();
 const a=await Account.create({user:alice,formatVersion:2,kind:'ordinary',currency:'INR',balancePaise:0});
 const b=await Account.create({user:bob,formatVersion:2,kind:'ordinary',currency:'INR',balancePaise:0});
 transaction={_id:new mongoose.Types.ObjectId(),fromAccount:a._id,toAccount:b._id,operation:'transfer'};
});
async function append(){const s=await mongoose.startSession();try{return await s.withTransaction(()=>service.appendFinancialOutbox({transaction,session:s}));}finally{await s.endSession();}}
test('outbox event intent is created in its caller transaction, minimal and stable',async()=>{
 await assert.rejects(service.appendFinancialOutbox({transaction}),/transaction/i);
 const row=await append();assert.equal(row.eventId,`financial-${transaction._id}`);assert.equal(row.status,'pending');
 assert.deepEqual(row.recipients.map(String).sort(),[String(alice),String(bob)].sort());
 assert.equal(await Outbox.countDocuments(),1);assert.equal('reason'in row,false);assert.equal('token'in row,false);
});
test('caller rollback removes outbox intent and no notification effect escapes',async()=>{
 const s=await mongoose.startSession();try{await assert.rejects(s.withTransaction(async()=>{await service.appendFinancialOutbox({transaction,session:s});throw new Error('rollback outbox');}),/rollback outbox/);}finally{await s.endSession();}
 assert.equal(await Outbox.countDocuments(),0);assert.equal(await Notification.countDocuments(),0);
});
test('malformed recipient ownership fails closed instead of persisting an unroutable event',async()=>{
 await Account.collection.updateOne({_id:transaction.toAccount},{$set:{user:null}});
 await assert.rejects(append(),{status:409,code:'INCOMPATIBLE_DATA'});
 assert.equal(await Outbox.countDocuments(),0);
});
test('expired leases recover; concurrent relay claims have exactly one owner',async()=>{
 await append();const now=new Date();
 const claims=await Promise.all(Array.from({length:10},(_,i)=>service.leaseEvent({owner:`relay-${i}`,now,leaseMs:1000})));
 assert.equal(claims.filter(Boolean).length,1);const claimed=claims.find(Boolean);
 assert.equal(await service.leaseEvent({owner:'other',now:new Date(now.getTime()+999),leaseMs:1000}),null);
 const recovered=await service.leaseEvent({owner:'recovery',now:new Date(now.getTime()+1001),leaseMs:1000});
 assert.equal(String(recovered._id),String(claimed._id));assert.equal(recovered.leaseOwner,'recovery');
});
test('publication failure retries with bounded backoff and eventually records terminal failure',async()=>{
 await append();let current=new Date();
 for(let i=0;i<3;i++){
  const row=await service.leaseEvent({owner:'failed-relay',now:current,leaseMs:1000});assert.ok(row);
  await service.recordDispatchFailure({eventId:row.eventId,owner:'failed-relay',now:current,maxAttempts:3,baseBackoffMs:10,errorCode:'QUEUE_UNAVAILABLE'});
  const next=await Outbox.findOne();current=new Date(next.availableAt.getTime()+1);
 }
 const row=await Outbox.findOne();assert.equal(row.status,'failed');assert.equal(row.dispatchAttempts,3);assert.equal(row.lastErrorCode,'QUEUE_UNAVAILABLE');
 assert.equal(await service.leaseEvent({owner:'later',now:current,leaseMs:1000}),null);
});
test('dispatched work remains recoverable after queue loss and stale workers cannot replace completion',async()=>{
 const event=await append(),now=new Date();await service.leaseEvent({owner:'relay',now,leaseMs:1000});
 assert.equal(await service.markDispatched({eventId:event.eventId,owner:'not-owner',now,recoveryMs:1000}),false);
 assert.equal(await service.markDispatched({eventId:event.eventId,owner:'relay',now,recoveryMs:1000}),true);
 assert.equal((await Outbox.findOne()).status,'dispatched');
 assert.equal(await service.leaseEvent({owner:'recover',now:new Date(now.getTime()+999),leaseMs:1000}),null);
 assert.ok(await service.leaseEvent({owner:'recover',now:new Date(now.getTime()+1001),leaseMs:1000}));
 await service.deliverEvent(event.eventId);
 assert.equal(await service.markDispatched({eventId:event.eventId,owner:'recover',now,recoveryMs:1000}),false);
 assert.equal((await Outbox.findOne()).status,'completed');
});
test('a final dispatched attempt is not declared failed before its recovery deadline',async()=>{
 const event=await append(),now=new Date();await service.leaseEvent({owner:'last-attempt',now,leaseMs:1000,maxAttempts:1});
 await service.markDispatched({eventId:event.eventId,owner:'last-attempt',now,recoveryMs:1000});
 assert.equal(await service.leaseEvent({owner:'early',now:new Date(now.getTime()+10),leaseMs:1000,maxAttempts:1}),null);
 assert.equal((await Outbox.findOne()).status,'dispatched');
});
test('idempotent consumers commit one notification per recipient including concurrent duplicates',async()=>{
 const event=await append();const results=await Promise.all(Array.from({length:10},()=>service.deliverEvent(event.eventId)));
 assert.equal(results.filter(r=>!r.replayed).length,1);assert.equal(await Notification.countDocuments(),2);
 assert.equal((await Outbox.findOne()).status,'completed');
 assert.equal((await service.deliverEvent(event.eventId)).replayed,true);assert.equal(await Notification.countDocuments(),2);
});
test('consumer failure before completion rolls back receipts and can be recovered safely',async()=>{
 const event=await append();await assert.rejects(service.deliverEvent(event.eventId,{checkpoint:async stage=>{if(stage==='notifications-created')throw new Error('receipt rollback');}}),/receipt rollback/);
 assert.equal(await Notification.countDocuments(),0);assert.equal((await Outbox.findOne()).status,'pending');
 await service.deliverEvent(event.eventId);assert.equal(await Notification.countDocuments(),2);
});
test('owner notification read and system failure inspection enforce permissions and bounds',async()=>{
 const event=await append();await service.deliverEvent(event.eventId);
 const a=await service.listNotifications({actor:{_id:alice},query:{limit:'1'}});assert.equal(a.notifications.length,1);assert.equal(String(a.notifications[0].recipient),String(alice));
 await assert.rejects(service.markRead({actor:{_id:bob},notificationId:String(a.notifications[0]._id)}),{status:404});
 await service.markRead({actor:{_id:alice},notificationId:String(a.notifications[0]._id)});assert.ok((await Notification.findById(a.notifications[0]._id)).readAt);
 await assert.rejects(service.listNotifications({actor:{_id:alice},query:{limit:'101'}}),{status:400});
 await assert.rejects(service.listJobs({actor:{_id:alice,systemUser:false},query:{}}),{status:403});
 assert.equal((await service.listJobs({actor:{_id:alice,systemUser:true},query:{}})).jobs.length,1);
});
