const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),express=require('express'),request=require('supertest');
const {randomUUID}=require('node:crypto');
const metric=async(t,name)=>(await t.registry.getMetricsAsJSON()).find(m=>m.name===name);
test('metrics are disabled by default and enabled listeners require a private token',async()=>{
 const {createTelemetry}=require('../src/observability/metrics');
 const disabled=createTelemetry();assert.equal(await disabled.startServer({host:'127.0.0.1',port:0}),null);await disabled.close();
 assert.throws(()=>createTelemetry({enabled:true,token:'short'}));
});
test('dedicated metrics server denies missing/wrong/query credentials and exposes no secret',async()=>{
 const {createTelemetry}=require('../src/observability/metrics'),token='synthetic-private-metrics-token-32bytes';
 const telemetry=createTelemetry({role:'api',enabled:true,token});
 try{
  const address=await telemetry.startServer({host:'127.0.0.1',port:0}),origin=`http://127.0.0.1:${address.port}`;
  for(const [route,headers]of [['/metrics',{}],['/metrics',{Authorization:'Bearer wrong'}],[`/metrics?token=${token}`,{}]])assert.equal((await fetch(origin+route,{headers})).status,401);
  const response=await fetch(origin+'/metrics',{headers:{Authorization:`Bearer ${token}`}});assert.equal(response.status,200);const text=await response.text();assert.match(text,/bank_http_requests_total/);assert.equal(text.includes(token),false);
  assert.equal((await fetch(origin+'/other',{headers:{Authorization:`Bearer ${token}`}})).status,404);
 }finally{await telemetry.close();await telemetry.close();}
});
test('HTTP instrumentation uses UUID correlation and one bounded unknown route for arbitrary paths',async()=>{
 const {createTelemetry}=require('../src/observability/metrics');const logs=[];
 const telemetry=createTelemetry({role:'api',enabled:true,token:'x'.repeat(32),logger:{log:(...args)=>logs.push(args)}}),app=express();app.use(telemetry.middleware());app.get('/api/auth/me',(req,res)=>res.json({ok:true}));
 const id=randomUUID();let response=await request(app).get('/api/auth/me').set('X-Request-Id',id);assert.equal(response.headers['x-request-id'],id);
 for(let i=0;i<100;i++)await request(app).get(`/private-${randomUUID()}?password=sentinel-secret`).set('X-Request-Id','malicious-cookie=secret');
 const counts=await metric(telemetry,'bank_http_requests_total');assert.equal(counts.values.length,2);assert.equal(counts.values.find(v=>v.labels.route==='unknown').value,100);
 const text=await telemetry.registry.metrics();for(const secret of [id,'sentinel-secret','malicious-cookie','password'])assert.equal(text.includes(secret),false);
 assert.equal((await metric(telemetry,'bank_http_active_requests')).values[0].value,0);assert.equal(logs.length,101);await telemetry.close();
});
test('aborted requests decrement active requests and count exactly once',async()=>{
 const {createTelemetry}=require('../src/observability/metrics'),telemetry=createTelemetry({enabled:true,token:'x'.repeat(32)}),app=express();app.use(telemetry.middleware());
 let admitted;const entered=new Promise(resolve=>admitted=resolve);app.get('/never',(req,res)=>admitted());const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 try{const req=http.get(`http://127.0.0.1:${server.address().port}/never`);req.on('error',()=>{});await entered;req.destroy();await new Promise(resolve=>setTimeout(resolve,25));assert.equal((await metric(telemetry,'bank_http_active_requests')).values[0].value,0);assert.equal((await metric(telemetry,'bank_http_requests_total')).values.reduce((n,v)=>n+v.value,0),1);}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await telemetry.close();}
});
test('financial outcomes remain distinct and observers cannot throw or create unbounded labels',async()=>{
 const {createTelemetry}=require('../src/observability/metrics'),telemetry=createTelemetry({enabled:true,token:'x'.repeat(32),logger:{log:()=>{throw new Error('observer sink');}}});
 for(const outcome of ['new_ack','replayed_ack','rejected','conflict','retry','error'])assert.doesNotThrow(()=>telemetry.observeFinancial({operation:'transfer',outcome,transactionId:'a'.repeat(24),reason:'private reason'}));
 assert.doesNotThrow(()=>telemetry.observeFinancial({get operation(){throw new Error('hostile');}}));telemetry.observeFinancial({operation:'untrusted-private',outcome:'private'});
 const counts=await metric(telemetry,'bank_financial_command_outcomes_total');assert.equal(counts.values.length,6);assert.ok(counts.values.every(v=>v.value===1));const text=await telemetry.registry.metrics();assert.equal(text.includes('private reason'),false);assert.equal(text.includes('a'.repeat(24)),false);await telemetry.close();
});

test('rejected asynchronous injected loggers cannot terminate a financial observer process',()=>{
 const {spawnSync}=require('node:child_process');
 const script=`
  const {createTelemetry}=require('./src/observability/metrics');
  const telemetry=createTelemetry({enabled:true,token:'x'.repeat(32),logger:{log:async()=>{throw new Error('synthetic observer failure');}}});
  telemetry.observeFinancial({operation:'transfer',outcome:'new_ack'});
  telemetry.recordReconciliation({healthy:true,issues:[]});
  setImmediate(async()=>{
   const rows=await telemetry.registry.getMetricsAsJSON();
   const count=rows.find(row=>row.name==='bank_financial_command_outcomes_total').values[0].value;
   await telemetry.close();
   console.log(JSON.stringify({count}));
  });`;
 const child=spawnSync(process.execPath,['--unhandled-rejections=strict','-e',script],{cwd:require('node:path').resolve(__dirname,'..'),encoding:'utf8',timeout:10000});
 assert.equal(child.error,undefined);assert.equal(child.status,0,child.stderr);assert.deepEqual(JSON.parse(child.stdout.trim()),{count:1});
});
test('reconciliation and failed collectors never fabricate healthy or zero operational state',async()=>{
 const {createTelemetry}=require('../src/observability/metrics'),telemetry=createTelemetry({role:'relay',enabled:true,token:'x'.repeat(32)});
 assert.equal((await metric(telemetry,'bank_reconciliation_healthy')).values[0].value,-1);
 telemetry.recordReconciliation({healthy:true,issues:[]});assert.equal((await metric(telemetry,'bank_reconciliation_healthy')).values[0].value,1);
 telemetry.recordReconciliation({healthy:false,issues:[{code:'synthetic'}]});assert.equal((await metric(telemetry,'bank_reconciliation_issue_count')).values[0].value,1);
 telemetry.recordReconciliation(null);assert.equal((await metric(telemetry,'bank_reconciliation_healthy')).values[0].value,-1);
 telemetry.setOperationalProvider(async()=>({outbox:{pending:3,dispatched:0,completed:2,failed:0},oldestPendingAgeSeconds:4,queue:{waiting:2,active:1,delayed:0,failed:0,completed:2,paused:0}}));
 await telemetry.registry.metrics();assert.equal((await metric(telemetry,'bank_outbox_events')).values.find(v=>v.labels.status==='pending').value,3);
 telemetry.setOperationalProvider(async()=>{throw new Error('redis://private-credential-sentinel');});await telemetry.registry.metrics();assert.equal((await metric(telemetry,'bank_outbox_events')).values.find(v=>v.labels.status==='pending').value,3);assert.equal((await metric(telemetry,'bank_collector_success')).values.find(v=>v.labels.collector==='operations').value,0);assert.equal((await telemetry.registry.metrics()).includes('private-credential'),false);await telemetry.close();
});
test('registries isolate replicas, dependency providers fail closed, and worker metrics are bounded',async()=>{
 const {createTelemetry}=require('../src/observability/metrics'),a=createTelemetry({role:'worker',enabled:true,token:'x'.repeat(32)}),b=createTelemetry({role:'api',enabled:true,token:'y'.repeat(32)});
 a.observeFinancial({operation:'reversal',outcome:'new_ack'});assert.equal((await metric(b,'bank_financial_command_outcomes_total')).values.length,0);
 assert.equal(await metric(a,'bank_outbox_events'),undefined);assert.equal(await metric(b,'bank_queue_jobs'),undefined);
 a.setDependencyProvider(async()=>({mongo:1,redis:0,ready:0}));await a.registry.metrics();assert.equal((await metric(a,'bank_dependency_up')).values.find(v=>v.labels.dependency==='redis').value,0);
 a.observeWorker({outcome:'completed',durationSeconds:.1});a.observeWorker({outcome:'unbounded'});assert.equal((await metric(a,'bank_worker_attempts_total')).values.length,1);a.relayHeartbeat();await a.close();await b.close();
});
test('stale or contradictory reconciliation is unknown and financial log arguments exclude arbitrary metadata',async()=>{
 const {createTelemetry}=require('../src/observability/metrics');let seconds=1000;const logs=[];
 const telemetry=createTelemetry({role:'relay',enabled:true,token:'x'.repeat(32),clock:()=>seconds,reconciliationMaxAgeSeconds:60,logger:{log:(...args)=>logs.push(args)}});
 telemetry.recordReconciliation({healthy:true,issues:[]});assert.equal((await metric(telemetry,'bank_reconciliation_healthy')).values[0].value,1);
 seconds+=61;assert.equal((await metric(telemetry,'bank_reconciliation_healthy')).values[0].value,-1);
 telemetry.recordReconciliation({healthy:true,issues:[{code:'synthetic'}]});assert.equal((await metric(telemetry,'bank_reconciliation_healthy')).values[0].value,-1);
 telemetry.observeFinancial({operation:'transfer',outcome:'rejected',reason:'private-sentinel',password:'private-sentinel',code:'private-sentinel',transactionId:'private-sentinel'});
 assert.equal(JSON.stringify(logs).includes('private-sentinel'),false);await telemetry.close();
});
