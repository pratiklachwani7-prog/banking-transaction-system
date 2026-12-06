const {test,before,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const mongoose=require('mongoose'),{startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model'),Account=require('../src/models/account.model'),Transaction=require('../src/models/transaction.model'),Ledger=require('../src/models/ledger.model');
const {execute,createFinancialService}=require('../src/services/transaction.service');
let actor,system,a,b;
before(async()=>{await startDatabase();await Promise.all([User,Account,Transaction,Ledger].map(m=>m.init()));actor=await User.create({name:'Fictional Metric Customer',email:'metric-financial@example.test',password:'fictional-password'});system=await User.create({name:'Fictional Metric Issuer',email:'metric-issuer@example.test',password:'fictional-password',systemUser:true});const issuer=await Account.create({user:system._id,kind:'system',formatVersion:2,balancePaise:0,currency:'INR'});[a,b]=await Account.create([1,2].map(()=>({user:actor._id,kind:'ordinary',formatVersion:2,balancePaise:0,currency:'INR'})));process.env.SYSTEM_ACCOUNT_ID=String(issuer._id);await execute({actor:system,operation:'funding',input:{toAccount:String(a._id),amountPaise:10000,idempotencyKey:'observe-fund'}});});after(stopDatabase);
const command=key=>({actor,requestId:randomUUID(),input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:1,idempotencyKey:key}});
test('telemetry records one final acknowledgement after a real driver retry, then a distinct replay with no private input',async()=>{
 const records=[];let attempts=0;
 const run=createFinancialService({telemetry:{observeFinancial:value=>records.push(value)},checkpoint:async stage=>{if(stage==='debited'&&attempts++===0)throw new mongoose.mongo.MongoServerError({message:'synthetic retry',errorLabels:['TransientTransactionError']});}});
 const request=command('observe-retry'),result=await run(request);await run(request);
 assert.equal(attempts,2);assert.deepEqual(records.map(r=>r.outcome),['new_ack','replayed_ack']);assert.ok(records.every(r=>r.transactionId===String(result.transaction._id)&&r.requestId===request.requestId));
 assert.ok(records.every(r=>!['actor','input','amountPaise','fromAccount','toAccount','idempotencyKey','reason'].some(k=>k in r)));assert.equal(await Ledger.countDocuments({transaction:result.transaction._id}),2);
});
test('rollback reports no acknowledgement and a throwing observer cannot change committed money or stable replay',async()=>{
 const records=[],before=await Transaction.countDocuments();
 const failing=createFinancialService({telemetry:{observeFinancial:r=>records.push(r)},checkpoint:async stage=>{if(stage==='outboxed')throw new Error('synthetic rollback');}});
 await assert.rejects(failing(command('observe-rollback')),/synthetic rollback/);assert.deepEqual(records.map(r=>r.outcome),['error']);assert.equal(await Transaction.countDocuments(),before);
 const run=createFinancialService({telemetry:{observeFinancial:()=>{throw new Error('synthetic sink failure');}}}),request=command('observe-throw'),result=await run(request);
 assert.equal((await run(request)).replayed,true);assert.equal(await Transaction.countDocuments(),before+1);assert.equal(await Ledger.countDocuments({transaction:result.transaction._id}),2);
});
test('lost commit acknowledgement resolves once before telemetry and rejected keys remain operational conflicts',async()=>{
 const records=[],original=mongoose.startSession;let injected=false;
 mongoose.startSession=async(...args)=>{const session=await original.apply(mongoose,args),transaction=session.withTransaction.bind(session);session.withTransaction=async(...options)=>{const result=await transaction(...options);if(!injected){injected=true;throw new mongoose.mongo.MongoServerError({message:'synthetic lost ack',errorLabels:['UnknownTransactionCommitResult']});}return result;};return session;};
 try{const run=createFinancialService({telemetry:{observeFinancial:r=>records.push(r)}}),request=command('observe-lost'),result=await run(request);assert.equal(result.replayed,true);assert.equal(records.length,1);assert.equal(records[0].outcome,'replayed_ack');await assert.rejects(run({...request,input:{...request.input,amountPaise:2}}),{code:'IDEMPOTENCY_CONFLICT'});assert.equal(records[1].outcome,'conflict');assert.equal(await Ledger.countDocuments({transaction:result.transaction._id}),2);}finally{mongoose.startSession=original;}
});
