const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const http=require('supertest');
const jwt=require('jsonwebtoken');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model');
const Blacklist=require('../src/models/backlist.model');
const app=require('../src/app');
let user,admin;
process.env.JWT_SECRET='frontend-session-test-only-secret';
before(async()=>{await startDatabase();user=await User.create({name:'Fictional Frontend User',email:'frontend@example.test',password:'fictional-password'});admin=await User.create({name:'Fictional Frontend Operator',email:'frontend-operator@example.test',password:'fictional-password',systemUser:true});});
after(stopDatabase);
const token=(person,extra={})=>jwt.sign({userId:String(person._id),...extra},process.env.JWT_SECRET,{expiresIn:'1h'});
test('current session requires authentication and returns only sanitized persisted identity and role',async()=>{
 await http(app).get('/api/auth/me').expect(401);
 const result=await http(app).get('/api/auth/me').set('Cookie',`token=${token(user)}`).expect(200);
 assert.deepEqual(Object.keys(result.body.user).sort(),['_id','email','name','systemUser']);
 assert.equal(result.body.user.systemUser,false);assert.equal(result.headers['cache-control'],'no-store');
 const elevated=await http(app).get('/api/auth/me').set('Cookie',`token=${token(admin)}`).expect(200);assert.equal(elevated.body.user.systemUser,true);
});
test('session bootstrap refuses expired, revoked and deleted-user credentials',async()=>{
 const expired=jwt.sign({userId:String(user._id)},process.env.JWT_SECRET,{expiresIn:-1});
 await http(app).get('/api/auth/me').set('Cookie',`token=${expired}`).expect(401);
 const revoked=token(user,{jti:'frontend-revoked'});await Blacklist.create({token:revoked});
 await http(app).get('/api/auth/me').set('Cookie',`token=${revoked}`).expect(401);
 const removed=await User.create({name:'Removed Fictional',email:'frontend-removed@example.test',password:'fictional-password'});const old=token(removed);await User.deleteOne({_id:removed._id});
 await http(app).get('/api/auth/me').set('Cookie',`token=${old}`).expect(401);
});
