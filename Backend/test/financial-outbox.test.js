const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model'),Account=require('../src/models/account.model');
const Transaction=require('../src/models/transaction.model'),Ledger=require('../src/models/ledger.model'),Audit=require('../src/models/audit.model'),Outbox=require('../src/models/outbox.model');
const {execute,createFinancialService}=require('../src/services/transaction.service');
let actor,system,source,a,b;
before(async()=>{
 await startDatabase();await Promise.all([User,Account,Transaction,Ledger,Audit,Outbox].map(m=>m.init()));
 actor=await User.create({name:'Outbox Customer',email:'outbox-customer@example.test',password:'fictional-password'});
 system=await User.create({name:'Outbox Issuer',email:'outbox-issuer@example.test',password:'fictional-password',systemUser:true});
 source=await Account.create({user:system._id,kind:'system',formatVersion:2,balancePaise:0,currency:'INR'});
 [a,b]=await Account.create([1,2].map(()=>({user:actor._id,kind:'ordinary',formatVersion:2,balancePaise:0,currency:'INR'})));
 process.env.SYSTEM_ACCOUNT_ID=String(source._id);
});after(stopDatabase);
test('funding transfer reversal each commit one durable intent; replays never duplicate and Redis is unnecessary',async()=>{
 const funding={actor:system,operation:'funding',input:{toAccount:String(a._id),amountPaise:10000,idempotencyKey:'outbox-funding'}};
 const funded=await execute(funding);await execute(funding);
 const transfer={actor,input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:1000,idempotencyKey:'outbox-transfer'}};
 const paid=await execute(transfer);await execute(transfer);
 const reversal={actor:system,operation:'reversal',input:{originalId:String(paid.transaction._id),reason:'Fictional outbox verification',idempotencyKey:'outbox-reversal'}};
 const reversed=await execute(reversal);await execute(reversal);
 for(const tx of [funded.transaction,paid.transaction,reversed.transaction]){
  const events=await Outbox.find({transaction:tx._id}).lean();assert.equal(events.length,1);
  assert.equal(events[0].eventId,`financial-${tx._id}`);assert.deepEqual(events[0].recipients.map(String),[String(actor._id)]);
  assert.equal(events[0].status,'pending');assert.equal(events[0].reason,undefined);
 }
});
test('failure after outbox insertion rolls back money, journal, audit and intent together',async()=>{
 const before={balance:(await Account.findById(a._id)).balancePaise,counts:await Promise.all([Transaction,Ledger,Audit,Outbox].map(m=>m.countDocuments()))};
 const run=createFinancialService({checkpoint:async name=>{if(name==='outboxed')throw new Error('Synthetic outbox rollback');}});
 await assert.rejects(run({actor,input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:1,idempotencyKey:'outbox-rollback'}}),/Synthetic outbox rollback/);
 assert.equal((await Account.findById(a._id)).balancePaise,before.balance);
 assert.deepEqual(await Promise.all([Transaction,Ledger,Audit,Outbox].map(m=>m.countDocuments())),before.counts);
});
