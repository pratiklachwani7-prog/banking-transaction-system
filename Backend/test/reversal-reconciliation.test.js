const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const mongoose=require('mongoose');
const {startDatabase,stopDatabase}=require('./helpers/database');
const Account=require('../src/models/account.model'),Transaction=require('../src/models/transaction.model'),Ledger=require('../src/models/ledger.model'),Audit=require('../src/models/audit.model');
const {reconcile}=require('../src/services/reconciliation.service');
const id=()=>new mongoose.Types.ObjectId();
let f;
before(startDatabase);after(stopDatabase);
beforeEach(async()=>{
 for(const model of [Account,Transaction,Ledger,Audit])await model.collection.deleteMany({});
 f={a:id(),b:id(),owner:id(),admin:id(),original:id(),reversal:id(),audit:id()};
 await Account.collection.insertMany([{_id:f.a,user:f.owner,kind:'ordinary',formatVersion:2,currency:'INR',status:'ACTIVE',balancePaise:0},{_id:f.b,user:f.owner,kind:'ordinary',formatVersion:2,currency:'INR',status:'ACTIVE',balancePaise:0}]);
 await Transaction.collection.insertMany([
 {_id:f.original,formatVersion:2,actor:f.owner,operation:'transfer',fromAccount:f.a,toAccount:f.b,amountPaise:100,currency:'INR',status:'COMPLETED'},
 {_id:f.reversal,formatVersion:2,actor:f.admin,operation:'reversal',reversalOf:f.original,authorizationAudit:f.audit,fromAccount:f.b,toAccount:f.a,amountPaise:100,currency:'INR',status:'COMPLETED'}]);
 for(const [transaction,from,to]of[[f.original,f.a,f.b],[f.reversal,f.b,f.a]])await Ledger.collection.insertMany([
 {formatVersion:2,transaction,account:from,type:'DEBIT',amountPaise:100,currency:'INR'},
 {formatVersion:2,transaction,account:to,type:'CREDIT',amountPaise:100,currency:'INR'}]);
 await Audit.collection.insertOne({_id:f.audit,eventKey:`financial:${f.reversal}`,eventType:'TRANSACTION_REVERSED',actor:f.admin,actorRole:'system',subjectType:'transaction',subjectId:f.reversal,transaction:f.reversal,createdAt:new Date()});
});
test('valid audited compensation reconciles without requiring operator to remain a current user',async()=>{
 const report=await reconcile();assert.equal(report.healthy,true,JSON.stringify(report.issues));
});
test('malformed lineage and administrative authorization evidence are independent findings',async()=>{
 await Transaction.collection.updateOne({_id:f.reversal},{$set:{reversalOf:id()}});
 assert.ok((await reconcile()).issues.some(x=>x.code==='INVALID_REVERSAL'));
 await Transaction.collection.updateOne({_id:f.reversal},{$set:{reversalOf:f.original}});
 for(const change of [{actorRole:'user'},{actor:id()},{subjectId:id()},{eventType:'TRANSACTION_COMMITTED'},{transaction:id()}]){
  const before=await Audit.collection.findOne({_id:f.audit});
  await Audit.collection.updateOne({_id:f.audit},{$set:change});
  assert.ok((await reconcile()).issues.some(x=>x.code==='INVALID_REVERSAL_AUTHORIZATION'));
  await Audit.collection.replaceOne({_id:f.audit},before);
 }
});
test('audit evidence shares financial snapshot when a separate writer corrupts it between reads',async()=>{
 const original=Transaction.collection.find;let injected=false;
 Transaction.collection.find=function(...args){
  const cursor=original.apply(this,args),read=cursor.toArray.bind(cursor);
  cursor.toArray=async()=>{if(!injected){injected=true;await Audit.collection.updateOne({_id:f.audit},{$set:{actorRole:'user'}});}return read();};return cursor;
 };
 try{assert.equal((await reconcile()).healthy,true);}finally{Transaction.collection.find=original;}
 assert.equal(injected,true);assert.equal((await reconcile()).healthy,false);
});
test('audit evidence cap cannot return a partial healthy report',async()=>{
 const second=id(),secondAudit=id();
 // Test-only invalid second compensation is sufficient to exercise completeness before analysis.
 await Transaction.collection.insertOne({_id:second,formatVersion:2,operation:'reversal',reversalOf:id(),authorizationAudit:secondAudit});
 await Audit.collection.insertOne({_id:secondAudit});
 await assert.rejects(reconcile({limit:100,auditLimit:1}),{status:503,code:'RECONCILIATION_LIMIT_EXCEEDED'});
});
