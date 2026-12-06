const {test,before,after}=require('node:test');const assert=require('node:assert/strict');
const mongoose=require('mongoose'),jwt=require('jsonwebtoken'),http=require('supertest');
const {startDatabase,stopDatabase}=require('./helpers/database');
const User=require('../src/models/user.model'),Account=require('../src/models/account.model'),outbox=require('../src/services/outbox.service');
let probe,alice,bob,system;
before(async()=>{
 process.env.JWT_SECRET='fictional-notification-api-test-only-secret';await startDatabase();await outbox.initializeOutbox();
 alice=await User.create({name:'Fictional Notice Alice',email:'notice-alice@example.test',password:'fictional-password'});
 bob=await User.create({name:'Fictional Notice Bob',email:'notice-bob@example.test',password:'fictional-password'});
 system=await User.create({name:'Fictional Notice Operator',email:'notice-operator@example.test',password:'fictional-password',systemUser:true});
 const a=await Account.create({user:alice._id,kind:'ordinary',formatVersion:2,currency:'INR',balancePaise:0}),b=await Account.create({user:bob._id,kind:'ordinary',formatVersion:2,currency:'INR',balancePaise:0});
 const session=await mongoose.startSession();let event;try{event=await session.withTransaction(()=>outbox.appendFinancialOutbox({transaction:{_id:new mongoose.Types.ObjectId(),operation:'transfer',fromAccount:a._id,toAccount:b._id},session}));}finally{await session.endSession();}await outbox.deliverEvent(event.eventId);
 probe=require('../src/app');
});after(stopDatabase);
const bearer=user=>`Bearer ${jwt.sign({userId:String(user._id)},process.env.JWT_SECRET,{expiresIn:'1h'})}`;
test('notification HTTP routes use authenticated ownership for list/read and reject arbitrary body fields',async()=>{
 await http(probe).get('/api/notifications').expect(401);
 const own=await http(probe).get('/api/notifications').set('Authorization',bearer(alice)).expect(200);assert.equal(own.body.notifications.length,1);assert.equal(own.headers['cache-control'],'no-store');
 const notification=own.body.notifications[0];assert.equal(notification.recipient,String(alice._id));
 await http(probe).post(`/api/notifications/${notification._id}/read`).set('Authorization',bearer(bob)).send({}).expect(404);
 await http(probe).post(`/api/notifications/${notification._id}/read`).set('Authorization',bearer(alice)).send({recipient:bob._id}).expect(400);
 await http(probe).post(`/api/notifications/${notification._id}/read`).set('Authorization',bearer(alice)).send({}).expect(200);
});
test('job inspection is persisted-system-only, bounded and contains no provider credentials',async()=>{
 await http(probe).get('/api/admin/jobs').set('Authorization',bearer(alice)).expect(403);
 const result=await http(probe).get('/api/admin/jobs?limit=1&status=completed').set('Authorization',bearer(system)).expect(200);
 assert.equal(result.body.jobs.length,1);assert.equal(result.body.jobs[0].status,'completed');
 assert.equal(result.headers['cache-control'],'no-store');
 assert.equal('recipients'in result.body.jobs[0],false);assert.equal('password'in result.body.jobs[0],false);
 await http(probe).get('/api/admin/jobs?limit=101').set('Authorization',bearer(system)).expect(400);
});
