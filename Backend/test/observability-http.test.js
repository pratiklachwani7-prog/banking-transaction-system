const {test}=require('node:test'),assert=require('node:assert/strict'),request=require('supertest'),{randomUUID}=require('node:crypto');
const app=require('../src/app'),{createTelemetry}=require('../src/observability/metrics'),{createLogger}=require('../src/observability/logger');
test('actual app records normalized requests and safe correlation without disclosing URL/query/body/header sentinels',async()=>{
 const lines=[],telemetry=createTelemetry({role:'api',enabled:true,token:'x'.repeat(40),logger:createLogger({role:'api',sink:line=>lines.push(line)})});
 const previous=app.locals.telemetryMiddleware;app.locals.telemetryMiddleware=telemetry.middleware();
 try{const id=randomUUID();const response=await request(app).get('/private-sentinel-account-path?password=private-sentinel-query').set('X-Request-Id',id).set('Authorization','Bearer private-sentinel-jwt').expect(404);assert.equal(response.headers['x-request-id'],id);const output=lines.join('');assert.ok(output.includes(id));assert.equal(output.includes('private-sentinel'),false);const rows=await telemetry.registry.getMetricsAsJSON();assert.ok(rows.find(r=>r.name==='bank_http_requests_total').values.some(v=>v.labels.route==='unknown'&&v.value===1));await request(app).get('/metrics').expect(404);}finally{app.locals.telemetryMiddleware=previous;await telemetry.close();}
});
test('startup attaches telemetry before HTTP and cleans it before limiter when listen fails',async()=>{
 const {start}=require('../src/config/startup'),order=[],fake={locals:{}},middleware=()=>{};
 await assert.rejects(start({env:{JWT_SECRET:'x'.repeat(40),MONGODB_URI:'mongodb://127.0.0.1/fictional'},app:fake,connect:async()=>{},initializeModels:async()=>{},setupAuthRateLimit:async()=>({mode:'disabled',middleware:()=>{},close:async()=>order.push('redis-close')}),setupTelemetry:async()=>{order.push('telemetry');return{middleware:()=>middleware,close:async()=>order.push('metrics-close')};},listen:async()=>{assert.equal(fake.locals.telemetryMiddleware,middleware);order.push('listen');throw new Error('synthetic listener failure');}}),/synthetic listener failure/);
 assert.deepEqual(order,['telemetry','listen','metrics-close','redis-close']);
});
test('configured telemetry startup failure never exposes HTTP and closes the initialized limiter',async()=>{
 const {start}=require('../src/config/startup');let listening=false,closed=false;
 await assert.rejects(start({env:{JWT_SECRET:'x'.repeat(40),MONGODB_URI:'mongodb://127.0.0.1/fictional'},app:{locals:{}},connect:async()=>{},initializeModels:async()=>{},setupAuthRateLimit:async()=>({middleware:()=>{},close:async()=>{closed=true;}}),setupTelemetry:async()=>{throw new Error('synthetic metrics configuration failure');},listen:async()=>{listening=true;}}),/synthetic metrics configuration failure/);assert.equal(listening,false);assert.equal(closed,true);
});
test('Kubernetes explicitly exposes the authenticated exporter to private pod-network scraping',()=>{
 const fs=require('node:fs'),path=require('node:path');
 for(const role of ['api','relay','worker']){const patch=JSON.parse(fs.readFileSync(path.join(__dirname,`../../k8s/monitoring/${role}-metrics-patch.yaml`),'utf8'));const env=patch.spec.template.spec.containers[0].env;assert.equal(env.find(e=>e.name==='METRICS_HOST')?.value,'0.0.0.0');}
});
test('a real metrics port collision is logged but does not prevent the banking listener from starting',async()=>{
 const net=require('node:net'),server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const fake={locals:{}},lines=[];let listening=false;
 try{await require('../src/config/startup').start({env:{JWT_SECRET:'x'.repeat(40),MONGODB_URI:'mongodb://127.0.0.1/fictional',METRICS_ENABLED:'true',METRICS_TOKEN:'x'.repeat(40),METRICS_HOST:'127.0.0.1',METRICS_PORT:String(server.address().port)},app:fake,logger:createLogger({role:'api',sink:line=>lines.push(line)}),connect:async()=>{},initializeModels:async()=>{},setupAuthRateLimit:async()=>({mode:'disabled',middleware:()=>{},close:async()=>{}}),listen:async()=>{listening=true;}});assert.equal(listening,true);assert.ok(lines.some(l=>JSON.parse(l).event==='metrics_startup_failed'));}finally{await fake.locals.closeTelemetry?.();await new Promise(resolve=>server.close(resolve));}
});
