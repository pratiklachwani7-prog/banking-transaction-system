const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('supertest'),jwt=require('jsonwebtoken');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model'),Account=require('../src/models/account.model');
const app=require('../src/app');let admin,user;
before(async()=>{
 process.env.JWT_SECRET='admin-list-isolated-tests';await startDatabase();await Promise.all([User.init(),Account.init()]);
 user=await User.create({name:'List Customer',email:'list-customer@example.test',password:'fictional-password'});
 admin=await User.create({name:'List Operator',email:'list-admin@example.test',password:'fictional-password',systemUser:true});
 for(let i=0;i<4;i++)await Account.create({user:user._id,kind:'ordinary',formatVersion:2,currency:'INR',balancePaise:0,status:i%2?'FROZEN':'ACTIVE'});
});after(stopDatabase);
const get=(query,actor=admin)=>http(app).get(`/api/admin/accounts${query}`).set('Authorization',`Bearer ${jwt.sign({userId:String(actor._id)},process.env.JWT_SECRET,{expiresIn:'1h'})}`);
test('administrative account monitor is role-protected, bounded, ordered and safely projected',async()=>{
 await http(app).get('/api/admin/accounts').expect(401);await get('',user).expect(403);
 const first=await get('?limit=2').expect(200);assert.equal(first.body.accounts.length,2);assert.ok(first.body.nextCursor);
 const second=await get(`?limit=2&cursor=${first.body.nextCursor}`).expect(200);
 assert.equal(new Set([...first.body.accounts,...second.body.accounts].map(a=>a._id)).size,4);
 assert.ok(first.body.accounts.every(a=>a.currency==='INR'&&!('password'in a)&&!('systemUser'in a)));
 assert.equal(first.headers['cache-control'],'no-store');
});
test('administrative monitor validates filters and does not accept query objects or oversized pages',async()=>{
 for(const query of ['?limit=101','?limit=0','?status=UNKNOWN','?cursor=bad','?user=x','?status[$ne]=ACTIVE'])await get(query).expect(400);
 const result=await get('?status=FROZEN').expect(200);assert.equal(result.body.accounts.length,2);
 assert.ok(result.body.accounts.every(a=>a.status==='FROZEN'));
});
