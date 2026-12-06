const {test}=require('node:test'),assert=require('node:assert/strict');
test('Mongo startup DNS waits through lookup failure and stale pod IP before accepting its own stable identity',async()=>{
 const {waitForSelfDns}=require('../../k8s/base/mongo-dns');let lookups=0,waits=0;
 const result=await waitForSelfDns({expected:'10.244.0.13',attempts:4,wait:async()=>{waits++;},lookup:async(host,options)=>{
  assert.equal(host,'mongo-0.mongo');assert.equal(options.all,true);lookups++;
  if(lookups===1)throw new Error('synthetic DNS not ready');return[{address:lookups===2?'10.244.0.2':'10.244.0.13',family:4}];
 }});
 assert.equal(result,true);assert.equal(lookups,3);assert.equal(waits,2);
});
test('Mongo startup DNS has a finite failure deadline, validates the expected pod IP and withholds raw lookup errors',async()=>{
 const {waitForSelfDns}=require('../../k8s/base/mongo-dns');let calls=0;
 await assert.rejects(waitForSelfDns({expected:'not-an-ip',lookup:async()=>{calls++;}}),/pod IP/);assert.equal(calls,0);
 await assert.rejects(waitForSelfDns({expected:'10.244.0.13',attempts:2,wait:async()=>{},lookup:async()=>{calls++;throw new Error('private resolver details');}}),error=>{assert.equal(error.message,'Owned Mongo self-DNS readiness deadline exceeded');return true;});assert.equal(calls,2);
});
