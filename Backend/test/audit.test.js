const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model');
const Account=require('../src/models/account.model');
const Transaction=require('../src/models/transaction.model');
const Ledger=require('../src/models/ledger.model');
const {execute,createFinancialService}=require('../src/services/transaction.service');
let Audit,actor,issuer,source,a,b;
before(async()=>{
 await startDatabase(); Audit=require('../src/models/audit.model');
 await Promise.all([User,Account,Transaction,Ledger,Audit].map(m=>m.init()));
 actor=await User.create({name:'Fictional Audit User',email:'audit@example.test',password:'fictional-password'});
 issuer=await User.create({name:'Fictional Audit Issuer',email:'audit-issuer@example.test',password:'fictional-password',systemUser:true});
 const account=user=>Account.create({user:user._id,kind:'ordinary',formatVersion:2,currency:'INR',balancePaise:0});
 source=await Account.create({user:issuer._id,kind:'system',formatVersion:2,currency:'INR',balancePaise:0});
 process.env.SYSTEM_ACCOUNT_ID=String(source._id);a=await account(actor);b=await account(actor);
});after(stopDatabase);
const payment=key=>({actor,operation:'transfer',input:{fromAccount:String(a._id),toAccount:String(b._id),amountPaise:100,idempotencyKey:key}});
test('financial audit commits once with paired effects and retries never append duplicate events',async()=>{
 const funded=await execute({actor:issuer,operation:'funding',input:{toAccount:String(a._id),amountPaise:10000,idempotencyKey:'audit-fund'}});
 const result=await execute(payment('audit-pay'));await execute(payment('audit-pay'));
 const events=await Audit.find({transaction:result.transaction._id}).lean();assert.equal(events.length,1);
 assert.equal(events[0].eventType,'TRANSACTION_COMMITTED');assert.equal(events[0].actorRole,'user');
 assert.equal(String(events[0].actor),String(actor._id));
 assert.equal((await Audit.findOne({transaction:funded.transaction._id})).actorRole,'system');
});
test('failure after audit insert rolls back money, journal, transaction and audit',async()=>{
 const counts=await Promise.all([Transaction.countDocuments(),Ledger.countDocuments(),Audit.countDocuments()]);
 const before=(await Account.findById(a._id)).balancePaise;
 const fail=createFinancialService({checkpoint:async stage=>{if(stage==='audited')throw new Error('audit checkpoint');}});
 await assert.rejects(fail(payment('audit-rollback')),/audit checkpoint/);
 assert.deepEqual(await Promise.all([Transaction.countDocuments(),Ledger.countDocuments(),Audit.countDocuments()]),counts);
 assert.equal((await Account.findById(a._id)).balancePaise,before);
});
test('audit is immutable across saves, updates, replacement, bulk mutation and deletion',async()=>{
 const row=await Audit.findOne();
 for(const action of [()=>Audit.updateOne({_id:row._id},{$set:{actorRole:'system'}}),()=>Audit.replaceOne({_id:row._id},row.toObject()),()=>Audit.deleteMany({}),()=>Audit.bulkWrite([{deleteOne:{filter:{_id:row._id}}}])])await assert.rejects(action(),/immutable/i);
 row.reason='changed';await assert.rejects(row.save(),/immutable/i);
});
