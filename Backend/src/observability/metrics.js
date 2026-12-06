const http=require('node:http'),{timingSafeEqual}=require('node:crypto'),{performance}=require('node:perf_hooks');
const client=require('@prometheus-io/client');
const {createLogger,safeRequestId,normalizeRoute}=require('./logger');
const ROLES=new Set(['api','relay','worker','observer']),METHODS=new Set(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']);
const OPERATIONS=new Set(['transfer','funding','reversal']),OUTCOMES=new Set(['new_ack','replayed_ack','rejected','conflict','retry','error']);
const WORKER_OUTCOMES=new Set(['completed','retry','terminal','error']),OUTBOX=['pending','dispatched','completed','failed'],QUEUE=['waiting','active','delayed','failed','completed','paused'];
const nonnegative=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
function createTelemetry({role='api',enabled=false,token,logger=createLogger({role}),clock=()=>Date.now()/1000,reconciliationMaxAgeSeconds=120}={}){
 if(enabled&&(typeof token!=='string'||Buffer.byteLength(token)<32))throw new Error('Private metrics token must contain at least32 bytes');
 const safeRole=ROLES.has(role)?role:'observer',registry=new client.Registry();registry.setDefaultLabels({role:safeRole});
 const counter=(name,help,labelNames=[])=>new client.Counter({name,help,labelNames,registers:[registry]});
 const gauge=(name,help,labelNames=[])=>new client.Gauge({name,help,labelNames,registers:[registry]});
 const relayGauge=(name,help,labelNames=[])=>new client.Gauge({name,help,labelNames,registers:safeRole==='relay'?[registry]:[]});
 const histogram=(name,help,labelNames)=>new client.Histogram({name,help,labelNames,registers:[registry],buckets:[.005,.01,.025,.05,.1,.25,.5,1,2,5,10,30,60]});
 const httpCount=counter('bank_http_requests_total','Completed or aborted HTTP requests by bounded template.',['method','route','status_class']);
 const httpDuration=histogram('bank_http_request_duration_seconds','HTTP request duration in seconds.',['method','route','status_class']);
 const active=gauge('bank_http_active_requests','Currently admitted HTTP requests.');active.set(0);
 const financial=counter('bank_financial_command_outcomes_total','Acknowledged financial command outcomes, not authoritative ledger totals.',['operation','outcome']);
 const reconHealthy=gauge('bank_reconciliation_healthy','Last actual reconciliation:1healthy,0discrepancies,-1unknown.');reconHealthy.set(-1);
 const reconSuccess=gauge('bank_reconciliation_last_success_timestamp_seconds','Timestamp of last completed bounded reconciliation.');reconSuccess.set(0);
 const reconRun=gauge('bank_reconciliation_last_run_timestamp_seconds','Timestamp of last reconciliation attempt.');reconRun.set(0);
 const reconLastHealthy=gauge('bank_reconciliation_last_healthy_timestamp_seconds','Timestamp of last completed reconciliation without discrepancies.');reconLastHealthy.set(0);
 const reconRuns=counter('bank_reconciliation_runs_total','Actual reconciliation attempts by bounded result.',['outcome']);
 const reconIssues=gauge('bank_reconciliation_issue_count','Findings in the last completed reconciliation; -1unknown.');reconIssues.set(-1);
 const dependency=gauge('bank_dependency_up','Observed actual dependency connection state.',['dependency']);
 const ready=gauge('bank_ready','Observed role readiness; -1unknown.');ready.set(-1);
 const workers=counter('bank_worker_attempts_total','Worker processing attempts by bounded result.',['outcome']);
 const workerDuration=histogram('bank_worker_attempt_duration_seconds','Worker attempt duration in seconds.',['outcome']);
 const workerActive=gauge('bank_worker_active_jobs','Active notification processing attempts.');workerActive.set(0);
 const outbox=relayGauge('bank_outbox_events','Last observed durable notification intents by bounded status.',['status']);
 const outboxAge=relayGauge('bank_outbox_oldest_pending_age_seconds','Age of oldest pending or dispatched durable intent.');
 const queue=relayGauge('bank_queue_jobs','Last actual queue state counts, exported by relay only.',['state']);
 const collection=gauge('bank_collector_success','Whether the last collection was complete.',['collector']);
 const collectionTime=gauge('bank_collector_last_success_timestamp_seconds','Last successful collector timestamp.',['collector']);
 const heartbeat=relayGauge('bank_relay_heartbeat_timestamp_seconds','Last completed relay polling heartbeat.');
 const relayPolls=new client.Counter({name:'bank_relay_polls_total',help:'Completed relay polls by bounded outcome.',labelNames:['outcome'],registers:safeRole==='relay'?[registry]:[]});
 let dependencyProvider,operationalProvider,server,closing,collectionPromise,lastReconciliationAt;
 const safe=fn=>{try{const result=fn();if(result&&typeof result.then==='function')Promise.resolve(result).catch(()=>{});return result;}catch{return false;}};
 const log=(level,event,fields)=>safe(()=>logger?.log(level,event,fields));
 const observed=(name,success)=>{collection.set({collector:name},success?1:0);if(success)collectionTime.set({collector:name},clock());};
 async function bounded(provider){let timer;try{return await Promise.race([Promise.resolve().then(provider),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Collector deadline')),2500);timer.unref();})]);}finally{clearTimeout(timer);}}
 async function collectProviders(){
  if(!enabled)return;
  if(lastReconciliationAt!==undefined&&clock()-lastReconciliationAt>reconciliationMaxAgeSeconds){reconHealthy.set(-1);reconIssues.set(-1);}
  if(collectionPromise)return collectionPromise;
  collectionPromise=(async()=>{
   if(dependencyProvider){try{const row=await bounded(dependencyProvider);if(!row||![row.mongo,row.redis,row.ready].every(v=>v===0||v===1))throw new Error('Invalid dependency state');dependency.set({dependency:'mongo'},row.mongo);dependency.set({dependency:'redis'},row.redis);ready.set(row.ready);observed('dependencies',true);}catch{observed('dependencies',false);log('warn','collector_failed',{dependency:'metrics',code:'COLLECTION_FAILED'});}}
   if(safeRole==='relay'&&operationalProvider){
    try{
     const row=await bounded(operationalProvider);
     const outboxValid=row&&row.outbox&&OUTBOX.every(k=>Number.isSafeInteger(row.outbox[k])&&row.outbox[k]>=0)&&nonnegative(row.oldestPendingAgeSeconds);
     const queueValid=row&&row.queue&&QUEUE.every(k=>Number.isSafeInteger(row.queue[k])&&row.queue[k]>=0);
     if(outboxValid){for(const status of OUTBOX)outbox.set({status},row.outbox[status]);outboxAge.set(row.oldestPendingAgeSeconds);}
     if(queueValid)for(const state of QUEUE)queue.set({state},row.queue[state]);
     observed('outbox',Boolean(outboxValid));observed('queue',Boolean(queueValid));observed('operations',Boolean(outboxValid&&queueValid));
    }catch{for(const name of ['outbox','queue','operations'])observed(name,false);log('warn','collector_failed',{dependency:'metrics',code:'COLLECTION_FAILED'});}
   }
  })().catch(()=>{}).finally(()=>{collectionPromise=undefined;});
  return collectionPromise;
 }
 const rawMetrics=registry.metrics.bind(registry),rawJSON=registry.getMetricsAsJSON.bind(registry);
 registry.metrics=async()=>{await collectProviders();return rawMetrics();};
 registry.getMetricsAsJSON=async(...args)=>{await collectProviders();return rawJSON(...args);};
 if(enabled)client.collectDefaultMetrics({register:registry,prefix:'bank_'});
 function middleware(){return(req,res,next)=>{
  const requestId=safeRequestId(safe(()=>req.headers?.['x-request-id']));req.requestId=requestId;res.setHeader('X-Request-Id',requestId);
  const started=performance.now();if(enabled)safe(()=>active.inc());let done=false;
  const finish=aborted=>{
   if(done)return;done=true;
   safe(()=>{
    const method=METHODS.has(req.method)?req.method:'OTHER';
    const template=typeof req.route?.path==='string'?`${req.baseUrl||''}${req.route.path}`:'unknown';
    const route=normalizeRoute(template),status=aborted?499:res.statusCode,status_class=status>=100&&status<=599?`${Math.floor(status/100)}xx`:'other';
    const seconds=Math.max(0,(performance.now()-started)/1000);
    if(enabled){active.dec();httpCount.inc({method,route,status_class});httpDuration.observe({method,route,status_class},seconds);}
    log('info',aborted?'http_request_aborted':'http_request_completed',{requestId,route,method,status,durationMs:seconds*1000});
   });
  };
  res.once('finish',()=>finish(false));res.once('close',()=>finish(!res.writableFinished));next();
 };}
 function observeFinancial(input){return safe(()=>{
  if(!enabled||!OPERATIONS.has(input?.operation)||!OUTCOMES.has(input?.outcome))return false;
  const fields={operation:input.operation,outcome:input.outcome};
  if(typeof input.requestId==='string')fields.requestId=safeRequestId(input.requestId);
  if(typeof input.transactionId==='string'&&/^[a-f0-9]{24}$/i.test(input.transactionId))fields.transactionId=input.transactionId.toLowerCase();
  financial.inc({operation:fields.operation,outcome:fields.outcome});log(fields.outcome==='error'?'error':'info','financial_command_completed',fields);return true;
 });}
 function recordReconciliation(result){return safe(()=>{
  if(!enabled)return false;reconRun.set(clock());
  if(!result||typeof result.healthy!=='boolean'||!Array.isArray(result.issues)||result.healthy!==(result.issues.length===0)){reconHealthy.set(-1);reconIssues.set(-1);reconRuns.inc({outcome:'unknown'});log('warn','reconciliation_failed',{code:'DATABASE_UNAVAILABLE',outcome:'unknown'});return false;}
  lastReconciliationAt=clock();reconHealthy.set(result.healthy?1:0);reconIssues.set(result.issues.length);reconSuccess.set(clock());if(result.healthy)reconLastHealthy.set(clock());reconRuns.inc({outcome:result.healthy?'healthy':'unhealthy'});log(result.healthy?'info':'error','reconciliation_completed',{outcome:result.healthy?'healthy':'unhealthy',issueCount:result.issues.length});return true;
 });}
 function observeWorker(input){return safe(()=>{if(!enabled||!WORKER_OUTCOMES.has(input?.outcome))return false;workers.inc({outcome:input.outcome});if(nonnegative(input.durationSeconds))workerDuration.observe({outcome:input.outcome},input.durationSeconds);return true;});}
 function setWorkerActive(value){return safe(()=>{if(enabled&&Number.isSafeInteger(value)&&value>=0)workerActive.set(value);});}
 function relayHeartbeat(){return safe(()=>{if(enabled)heartbeat.set(clock());});}
 function observeRelay(input){return safe(()=>{if(enabled&&safeRole==='relay'&&['idle','dispatched','retry','error'].includes(input?.outcome))relayPolls.inc({outcome:input.outcome});});}
 function setDependencyProvider(provider){return safe(()=>{if(typeof provider!=='function')return false;dependencyProvider=provider;return true;});}
 function setOperationalProvider(provider){return safe(()=>{if(safeRole!=='relay'||typeof provider!=='function')return false;operationalProvider=provider;return true;});}
 async function startServer({host='0.0.0.0',port=9464}={}){
  if(!enabled)return null;if(server?.listening)return server.address();
  const expected=Buffer.from(`Bearer ${token}`);
  server=http.createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
   const supplied=typeof req.headers.authorization==='string'?Buffer.from(req.headers.authorization):Buffer.alloc(0);
   if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)){res.writeHead(401);res.end('Unauthorized');return;}
   if(req.method!=='GET'||req.url!=='/metrics'){res.writeHead(404);res.end('Not found');return;}
   try{const text=await registry.metrics();if(!res.destroyed){res.setHeader('Content-Type',registry.contentType);res.end(text);}}
   catch{if(!res.destroyed){res.writeHead(503);res.end('Metrics unavailable');}log('warn','collector_failed',{dependency:'metrics',code:'METRICS_UNAVAILABLE'});}
  });
  server.requestTimeout=5000;server.headersTimeout=5000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});log('info','metrics_started');return server.address();
 }
 function close(){
  if(closing)return closing;
  closing=(async()=>{if(!server?.listening)return;await new Promise(resolve=>{const timer=setTimeout(()=>{server.closeAllConnections();resolve();},3000);timer.unref();server.close(()=>{clearTimeout(timer);resolve();});server.closeIdleConnections();});log('info','metrics_stopped');})();return closing;
 }
 return Object.freeze({registry,middleware,observeFinancial,recordReconciliation,observeWorker,setWorkerActive,relayHeartbeat,observeRelay,setDependencyProvider,setOperationalProvider,startServer,close});
}
module.exports={createTelemetry};
