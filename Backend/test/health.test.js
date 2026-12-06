const {test,before,after}=require('node:test'),assert=require('node:assert/strict');
const request=require('supertest'),mongoose=require('mongoose');
const {startDatabase,stopDatabase}=require('./helpers/database');
const app=require('../src/app');
before(startDatabase);after(stopDatabase);
test('public readiness reports connected state without exposing configuration or credentials',async()=>{
 const response=await request(app).get('/api/health').expect(200);
 assert.equal(response.body.status,'ready');assert.equal(response.body.database,'connected');
 assert.equal(JSON.stringify(response.body).includes('mongodb://'),false);
 assert.equal(response.headers['cache-control'],'no-store');
});
test('readiness fails after an actual database disconnect',async()=>{
 await mongoose.disconnect();const response=await request(app).get('/api/health').expect(503);
 assert.equal(response.body.status,'not-ready');assert.equal(response.body.database,'unavailable');
});
