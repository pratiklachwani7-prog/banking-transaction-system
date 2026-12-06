const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const http=require('supertest'),jwt=require('jsonwebtoken');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model'),Account=require('../src/models/account.model'),app=require('../src/app');
let user,token;
before(async()=>{process.env.JWT_SECRET='account-list-browser-tests';await startDatabase();user=await User.create({name:'Fictional Browser',email:'list-browser@example.test',password:'fictional-password'});token=jwt.sign({userId:String(user._id)},process.env.JWT_SECRET,{expiresIn:'1h'});});after(stopDatabase);
const get=()=>http(app).get('/api/accounts').set('Authorization',`Bearer ${token}`);
test('browser account list fails closed on legacy finance instead of returning ambiguous balances',async()=>{
 const legacy=await Account.collection.insertOne({user:user._id,status:'ACTIVE',currency:'INR'});
 try{await get().expect(409);}finally{await Account.collection.deleteOne({_id:legacy.insertedId});}
});
test('owned list projects safe fields and protects browser financial responses from caching',async()=>{
 const row=await Account.create({user:user._id,kind:'ordinary',formatVersion:2,currency:'INR',balancePaise:0});
 await Account.collection.updateOne({_id:row._id},{$set:{privateInternalNote:'must not reach client'}});
 const result=await get().expect(200);assert.equal(result.headers['cache-control'],'no-store');
 assert.equal(result.body.accounts[0].privateInternalNote,undefined);assert.equal(result.body.accounts[0].revision,0);
});
