const {test}=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http');
test('API shutdown drains admitted requests before Redis/database cleanup and is idempotent',async()=>{
 const {createShutdown}=require('../src/config/shutdown');
 let release,entered;const admitted=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve),order=[];
 const server=http.createServer(async(req,res)=>{entered();await gate;res.end('completed');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const response=fetch(`http://127.0.0.1:${server.address().port}`).then(r=>r.text());await admitted;
 const app={locals:{}};
 const shutdown=createShutdown({server,app,closeLimiter:async()=>order.push('redis'),disconnect:async()=>order.push('mongo'),timeoutMs:1000});
 const first=shutdown();assert.equal(app.locals.shuttingDown,true);assert.deepEqual(order,[]);
 release();assert.equal(await response,'completed');await first;await shutdown();assert.deepEqual(order,['redis','mongo']);
});
test('API shutdown deadline closes a stuck request and still releases dependencies',async()=>{
 const {createShutdown}=require('../src/config/shutdown');
 let entered;const admitted=new Promise(resolve=>entered=resolve),order=[];
 const server=http.createServer((req,res)=>{res.writeHead(200);res.write('partial');entered();});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const response=fetch(`http://127.0.0.1:${server.address().port}`).then(r=>r.text()).catch(()=>null);
 await admitted;
 const shutdown=createShutdown({server,app:{locals:{}},timeoutMs:50,closeLimiter:async()=>order.push('redis'),disconnect:async()=>order.push('mongo')});
 await assert.rejects(shutdown(),/HTTP shutdown deadline/);await response;
 assert.deepEqual(order,['redis','mongo']);assert.equal(server.listening,false);
});
