const mongoose=require('mongoose');
const {createRedisConnection,closeRedis}=require('../config/redis');
const outbox=require('../services/outbox.service');
const {createQueue,createWorker}=require('./queue');
const {createRelay}=require('./relay');
const {createLogger}=require('../observability/logger');
const {createTelemetry}=require('../observability/metrics');
const observe=fn=>{try{const result=fn();if(result&&typeof result.then==='function')Promise.resolve(result).catch(()=>{});}catch{/* Observability cannot alter durable processing. */}};
async function deadline(promise,milliseconds){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Worker shutdown deadline')),milliseconds);})]);}finally{clearTimeout(timer);}}
function createReconciliationScheduler({run,telemetry,intervalMs=30000}={}){
 if(typeof run!=='function'||!Number.isSafeInteger(intervalMs)||intervalMs<10||intervalMs>300000)throw new Error('Bounded readonly reconciliation scheduler required');
 let timer,pending,stopping=false,closing;
 async function tick(){
  if(stopping||pending)return null;
  pending=(async()=>{try{const result=await run();if(!stopping)observe(()=>telemetry?.recordReconciliation(result));return result;}catch{if(!stopping)observe(()=>telemetry?.recordReconciliation(null));return null;}})().finally(()=>{pending=undefined;});
  return pending;
 }
 function start(){if(timer||stopping)return;timer=setInterval(()=>{void tick();},intervalMs);timer.unref();void tick();}
 function close(){if(closing)return closing;stopping=true;clearInterval(timer);closing=(async()=>{if(pending)await deadline(pending,2000).catch(()=>{});})();return closing;}
 return{tick,start,close};
}
async function startRuntime({role,env=process.env}={}){
 if(!['relay','worker'].includes(role))throw new Error('Invalid worker role');
 if(typeof env.MONGODB_URI!=='string'||!/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI))throw new Error('MongoDB configuration required');
 if(env.METRICS_ENABLED!==undefined&&!['true','false'].includes(env.METRICS_ENABLED))throw new Error('Invalid metrics mode');
 const enabled=env.METRICS_ENABLED==='true',port=Number(env.METRICS_PORT||9464),host=env.METRICS_HOST||'127.0.0.1';
 if(enabled&&(!Number.isInteger(port)||port<1||port>65535||!['127.0.0.1','0.0.0.0'].includes(host)))throw new Error('Invalid private metrics listener');
 const intervalMs=Number(env.RECONCILIATION_INTERVAL_MS||30000),scanLimit=Number(env.RECONCILIATION_SCAN_LIMIT||10000);
 if(enabled&&role==='relay'&&(!Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>300000||!Number.isSafeInteger(scanLimit)||scanLimit<1||scanLimit>50000))throw new Error('Invalid bounded reconciliation policy');
 const logger=createLogger({role}),log=record=>logger.log(record.level,record.event,record);
 const telemetry=createTelemetry({role,enabled,token:env.METRICS_TOKEN,logger});
 const connection=createRedisConnection({url:env.REDIS_URL,role:role==='worker'?'worker':'producer'});
 let component,relay,scheduler,closing=false,closingPromise;
 try{
  await mongoose.connect(env.MONGODB_URI,{serverSelectionTimeoutMS:10000});await outbox.initializeOutbox();
  await connection.connect();
  if(role==='worker'){component=createWorker({connection,prefix:env.REDIS_KEY_PREFIX||'bank',log,telemetry});await component.waitUntilReady();}
  else{const queue=createQueue({connection,prefix:env.REDIS_KEY_PREFIX||'bank',log});component={close:async()=>{await relay?.close();await queue.close();}};await queue.waitUntilReady();relay=createRelay({queue,log,telemetry});telemetry.setOperationalProvider(()=>outbox.collectOperationalState({queue}));}
  telemetry.setDependencyProvider(()=>({mongo:mongoose.connection.readyState===1?1:0,redis:connection.status==='ready'?1:0,ready:!closing&&mongoose.connection.readyState===1&&connection.status==='ready'&&(role==='worker'?component?.isRunning():relay?.isRunning())?1:0}));
  // A configured exporter failure is observable, but cannot stop financial receipts.
  try{await telemetry.startServer({host,port});}catch{log({level:'error',event:'metrics_startup_failed',code:'METRICS_UNAVAILABLE'});}
  if(relay){relay.start();if(enabled){scheduler=createReconciliationScheduler({run:()=>require('../services/reconciliation.service').reconcile({limit:scanLimit}),telemetry,intervalMs});scheduler.start();}}
  log({level:'info',event:`${role}_ready`});
  return{telemetry,close:()=>{
   if(closingPromise)return closingPromise;closing=true;
   closingPromise=(async()=>{try{await deadline((async()=>{await scheduler?.close();await component.close();})(),10000);}finally{await telemetry.close();await closeRedis(connection);await mongoose.disconnect();}})();return closingPromise;
  }};
 }catch(error){await scheduler?.close();await deadline(Promise.resolve().then(()=>component?.close()),10000).catch(()=>{});await telemetry.close();await closeRedis(connection);await mongoose.disconnect();throw error;}
}
async function main(role){
 require('dotenv').config({quiet:true});const logger=createLogger({role});let runtime;
 try{runtime=await startRuntime({role});}catch{logger.log('error',`${role}_startup_failed`,{code:'CONFIGURATION_OR_SERVICE_UNAVAILABLE'});process.exitCode=1;return;}
 const shutdown=()=>runtime.close().then(()=>logger.log('info',`${role}_stopped`)).catch(()=>{logger.log('error',`${role}_shutdown_failed`,{code:'SHUTDOWN_DEADLINE'});process.exitCode=1;});
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
module.exports={startRuntime,main,createReconciliationScheduler};
