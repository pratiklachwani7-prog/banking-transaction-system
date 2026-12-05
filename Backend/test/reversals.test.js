const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const mongoose=require('mongoose');
const http=require('supertest');
const jwt=require('jsonwebtoken');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model'),Account=require('../src/models/account.model');
const Transaction=require('../src/models/transaction.model'),Ledger=require('../src/models/ledger.model'),Audit=require('../src/models/audit.model');
const {execute,createFinancialService}=require('../src/services/transaction.service');
const {reconcile}=require('../src/services/reconciliation.service');
const app=require('../src/app');
let owner,issuer,source,serial=0;
before(async()=>{
 process.env.JWT_SECRET='reversal-tests-only-secret';await startDatabase();
 await Promise.all([User,Account,Transaction,Ledger,Audit].map(m=>m.init()));
 owner=await User.create({name:'Fictional Reversal Owner',email:'reversal-owner@example.test',password:'fictional-password'});
 issuer=await User.create({name:'Fictional Reversal Operator',email:'reversal-system@example.test',password:'fictional-password',systemUser:true});
 source=await Account.create({user:issuer._id,kind:'system',formatVersion:2,balancePaise:0,currency:'INR'});
 process.env.SYSTEM_ACCOUNT_ID=String(source._id);
});after(stopDatabase);
async function fixture(){
 const a=await Account.create({user:owner._id,kind:'ordinary',formatVersion:2,balancePaise:0,currency:'INR'});
 const b=await Account.create({user:owner._id,kind:'ordinary',formatVersion:2,balancePaise:0,currency:'INR'});
 const n=++serial;
 const funding=await execute({actor:issuer,operation:'funding',input:{toAccount:String(a._id),amountPaise:10000,idempotencyKey:`rev-fund-${n}`}});
 const original=(await execute({actor:owner,operation:'transfer',input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:5000,idempotencyKey:`rev-original-${n}`}})).transaction;
 return {a,b,original,funding:funding.transaction};
}
const request=(original,key)=>({actor:issuer,operation:'reversal',input:{originalId:String(original._id),reason:'Fictional correction',idempotencyKey:key}});
test('full system reversal preserves original bytes and creates exact compensation and authorization audit',async()=>{
 const {a,b,original}=await fixture();
 const beforeOriginal=await Transaction.collection.findOne({_id:original._id});
 const beforeEntries=await Ledger.collection.find({transaction:original._id}).sort({_id:1}).toArray();
 const result=await execute(request(original,'rev-success'));
 assert.equal(result.replayed,false);assert.equal(result.transaction.operation,'reversal');
 assert.equal(String(result.transaction.reversalOf),String(original._id));
 assert.equal(String(result.transaction.fromAccount),String(b._id));assert.equal(String(result.transaction.toAccount),String(a._id));
 assert.equal((await Account.findById(a._id)).balancePaise,10000);assert.equal((await Account.findById(b._id)).balancePaise,0);
 assert.deepEqual(await Transaction.collection.findOne({_id:original._id}),beforeOriginal);
 assert.deepEqual(await Ledger.collection.find({transaction:original._id}).sort({_id:1}).toArray(),beforeEntries);
 assert.equal(await Ledger.countDocuments({transaction:result.transaction._id}),2);
 const event=await Audit.findById(result.transaction.authorizationAudit).lean();
 assert.equal(event.eventType,'TRANSACTION_REVERSED');assert.equal(event.actorRole,'system');
 assert.equal(String(event.transaction),String(result.transaction._id));
 assert.equal((await reconcile()).healthy,true);
});
test('reversal eligibility, roles, input and special account boundaries reject without financial writes',async()=>{
 const {original,funding}=await fixture();const count=await Transaction.countDocuments();
 await assert.rejects(execute({...request(original,'forbidden'),actor:owner}),{status:403});
 await assert.rejects(execute(request(funding,'funding-reverse')),{code:'REVERSAL_NOT_ELIGIBLE'});
 await assert.rejects(execute(request({_id:new mongoose.Types.ObjectId()},'unknown-original')),{status:404});
 for(const extra of [{amountPaise:1},{fromAccount:String(source._id)},{reason:''}]){
  const req=request(original,'invalid-rev');Object.assign(req.input,extra);
  await assert.rejects(execute(req),{code:'INVALID_REQUEST'});
 }
 assert.equal(await Transaction.countDocuments(),count);
 const completed=await execute(request(original,'eligible'));
 await assert.rejects(execute(request(completed.transaction,'reverse-reversal')),{code:'REVERSAL_NOT_ELIGIBLE'});
});
test('same key replays before state checks, changed payload conflicts and other keys cannot reverse twice',async()=>{
 const {b,original}=await fixture();const req=request(original,'rev-replay');const first=await execute(req);
 await Account.collection.updateOne({_id:b._id},{$set:{status:'FROZEN'}});
 const replay=await execute(req);assert.equal(replay.replayed,true);assert.equal(String(replay.transaction._id),String(first.transaction._id));
 const changed=request(original,'rev-replay');changed.input.reason='Different correction';
 await assert.rejects(execute(changed),{code:'IDEMPOTENCY_CONFLICT'});
 await assert.rejects(execute(request(original,'another-key')),{code:'ALREADY_REVERSED'});
 await Account.collection.updateOne({_id:b._id},{$set:{status:'ACTIVE'}});
});
test('concurrent distinct reversal keys commit exactly once; concurrent identical keys share identity',async()=>{
 const {original}=await fixture();
 const distinct=await Promise.allSettled(Array.from({length:15},(_,i)=>execute(request(original,`rev-race-${i}`))));
 assert.equal(distinct.filter(x=>x.status==='fulfilled').length,1);
 assert.ok(distinct.filter(x=>x.status==='rejected').every(x=>x.reason.code==='ALREADY_REVERSED'));
 const next=await fixture();const identical=await Promise.all(Array.from({length:15},()=>execute(request(next.original,'rev-race-same'))));
 assert.equal(new Set(identical.map(x=>String(x.transaction._id))).size,1);assert.equal(identical.filter(x=>!x.replayed).length,1);
 assert.equal(await Transaction.countDocuments({reversalOf:original._id}),1);
});
test('insufficient recipient funds and inactive accounts cannot be bypassed; failed key can retry',async()=>{
 const {a,b,original}=await fixture();
 await execute({actor:owner,operation:'transfer',input:{fromAccount:String(b._id),toAccount:String(a._id),amountPaise:100,idempotencyKey:'rev-spend'}});
 await assert.rejects(execute(request(original,'rev-insufficient')),{code:'INSUFFICIENT_FUNDS'});
 await execute({actor:owner,operation:'transfer',input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:100,idempotencyKey:'rev-return'}});
 await Account.collection.updateOne({_id:b._id},{$set:{status:'FROZEN'}});
 await assert.rejects(execute(request(original,'rev-insufficient')),{code:'ACCOUNT_UNAVAILABLE'});
 await Account.collection.updateOne({_id:b._id},{$set:{status:'ACTIVE'}});
 await execute(request(original,'rev-insufficient'));assert.equal((await Account.findById(b._id)).balancePaise,0);
});
test('every reversal write failure rolls back money, compensation, audit and original uniqueness claim',async()=>{
 const {a,b,original}=await fixture();const counts=await Promise.all([Transaction.countDocuments(),Ledger.countDocuments(),Audit.countDocuments()]);
 for(const stage of ['claimed','debited','credited','debit-ledger','credit-ledger','audited']){
  const fail=createFinancialService({checkpoint:async name=>{if(name===stage)throw new Error(`reversal failure ${stage}`);}});
  await assert.rejects(fail(request(original,`rev-rollback-${stage}`)),/reversal failure/);
  assert.deepEqual(await Promise.all([Transaction.countDocuments(),Ledger.countDocuments(),Audit.countDocuments()]),counts);
  assert.equal((await Account.findById(a._id)).balancePaise,5000);assert.equal((await Account.findById(b._id)).balancePaise,5000);
 }
 await execute(request(original,'rev-rollback-claimed'));
});
test('closed accounts and destination overflow reject without reserving a reversal',async()=>{
 const {a,b,original}=await fixture();
 await Account.collection.updateOne({_id:a._id},{$set:{balancePaise:Number.MAX_SAFE_INTEGER}});
 try{await assert.rejects(execute(request(original,'rev-overflow')),{code:'BALANCE_LIMIT'});}
 finally{await Account.collection.updateOne({_id:a._id},{$set:{balancePaise:5000}});}
 await Account.collection.updateOne({_id:b._id},{$set:{status:'CLOSED'}});
 try{await assert.rejects(execute(request(original,'rev-closed')),{code:'ACCOUNT_UNAVAILABLE'});}
 finally{await Account.collection.updateOne({_id:b._id},{$set:{status:'ACTIVE'}});}
 assert.equal(await Transaction.countDocuments({reversalOf:original._id}),0);
 assert.equal((await Account.findById(b._id)).balancePaise,5000);
});
test('corrupted original actor or journal evidence is not eligible for a new compensating payment',async()=>{
 const {original}=await fixture();
 await Transaction.collection.updateOne({_id:original._id},{$set:{actor:issuer._id}});
 try{await assert.rejects(execute(request(original,'rev-original-actor')),{code:'INCOMPATIBLE_DATA'});}
 finally{await Transaction.collection.updateOne({_id:original._id},{$set:{actor:owner._id}});}
 const debit=await Ledger.collection.findOne({transaction:original._id,type:'DEBIT'});
 await Ledger.collection.updateOne({_id:debit._id},{$set:{amountPaise:1}});
 try{await assert.rejects(execute(request(original,'rev-original-pair')),{code:'INCOMPATIBLE_DATA'});}
 finally{await Ledger.collection.replaceOne({_id:debit._id},debit);}
 assert.equal(await Transaction.countDocuments({reversalOf:original._id}),0);
});
test('actual committed reversal with lost acknowledgement resolves same key once and ends session',async()=>{
 const {original}=await fixture();const originalStart=mongoose.startSession;let ended=0;
 mongoose.startSession=async(...args)=>{
  const session=await originalStart.apply(mongoose,args),run=session.withTransaction.bind(session),end=session.endSession.bind(session);
  session.withTransaction=async(...options)=>{await run(...options);throw new mongoose.mongo.MongoServerError({message:'lost reversal ack',errorLabels:['UnknownTransactionCommitResult']});};
  session.endSession=async()=>{ended++;return end();};return session;
 };
 try{const result=await execute(request(original,'rev-lost-ack'));assert.equal(result.replayed,true);assert.equal(ended,1);assert.equal(await Transaction.countDocuments({reversalOf:original._id}),1);}
 finally{mongoose.startSession=originalStart;}
});
test('reconciliation detects corrupted reversal lineage and missing authorization evidence without repair',async()=>{
 const {original}=await fixture();const result=await execute(request(original,'rev-corruption'));
 await Transaction.collection.updateOne({_id:result.transaction._id},{$set:{reversalOf:new mongoose.Types.ObjectId()}});
 assert.ok((await reconcile()).issues.some(x=>x.code==='INVALID_REVERSAL'));
 await Transaction.collection.updateOne({_id:result.transaction._id},{$set:{reversalOf:original._id}});
 const event=await Audit.collection.findOne({_id:result.transaction.authorizationAudit});
 await Audit.collection.deleteOne({_id:event._id});
 assert.ok((await reconcile()).issues.some(x=>x.code==='INVALID_REVERSAL_AUTHORIZATION'));
 await Audit.collection.insertOne(event);assert.equal((await reconcile()).healthy,true);
});
test('reversal HTTP authorization, replay and owned history expose lineage without private reasons',async()=>{
 const {a,original}=await fixture();
 const token=u=>jwt.sign({userId:String(u._id)},process.env.JWT_SECRET,{expiresIn:'1h'});
 const url=`/api/transactions/${original._id}/reversals`,body={idempotencyKey:'rev-http',reason:'Private fictional reason'};
 await http(app).post(url).send(body).expect(401);
 await http(app).post(url).set('Authorization',`Bearer ${token(owner)}`).send(body).expect(403);
 await http(app).post(url).set('Authorization',`Bearer ${token(issuer)}`).send({...body,originalId:String(source._id)}).expect(400);
 await http(app).post(url).set('Authorization',`Bearer ${token(issuer)}`).send({...body,amountPaise:1}).expect(400);
 const first=await http(app).post(url).set('Authorization',`Bearer ${token(issuer)}`).send(body).expect(201);
 await http(app).post(url).set('Authorization',`Bearer ${token(issuer)}`).send(body).expect(200);
 const detail=await http(app).get(`/api/transactions/${original._id}`).set('Authorization',`Bearer ${token(owner)}`).expect(200);
 assert.equal(detail.body.transaction.reversalStatus,'REVERSED');
 assert.equal(JSON.stringify(detail.body).includes(body.reason),false);
 assert.ok(first.body.transaction.reversalOf);
 const history=await http(app).get(`/api/accounts/${a._id}/transactions`).set('Authorization',`Bearer ${token(owner)}`).expect(200);
 assert.ok(JSON.stringify(history.body).includes(String(first.body.transaction._id)));
});
