const {test}=require('node:test'),assert=require('node:assert/strict'),request=require('supertest'),{randomUUID}=require('node:crypto');
const app=require('../src/app');
test('deployment-only instance UUID identifies the server handling a request without trusting client headers',async()=>{
 const previous=process.env.BANK_INSTANCE_ID,uuid=randomUUID();
 try{
  process.env.BANK_INSTANCE_ID=uuid;
  const result=await request(app).get('/api/health').set('X-Bank-Instance',randomUUID());
  assert.equal(result.headers['x-bank-instance'],uuid);
 }finally{if(previous===undefined)delete process.env.BANK_INSTANCE_ID;else process.env.BANK_INSTANCE_ID=previous;}
});
test('instance header is absent by default and cannot expose arbitrary environment text or incoming values',async()=>{
 const previous=process.env.BANK_INSTANCE_ID;
 try{
  for(const value of [undefined,'private-configuration-not-a-uuid','invalid\r\nInjected: value']){
   if(value===undefined)delete process.env.BANK_INSTANCE_ID;else process.env.BANK_INSTANCE_ID=value;
   const result=await request(app).get('/api/health').set('X-Bank-Instance',randomUUID());assert.equal(result.headers['x-bank-instance'],undefined);
  }
 }finally{if(previous===undefined)delete process.env.BANK_INSTANCE_ID;else process.env.BANK_INSTANCE_ID=previous;}
});
