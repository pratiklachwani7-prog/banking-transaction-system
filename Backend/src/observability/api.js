const mongoose=require('mongoose');
const {createTelemetry}=require('./metrics'),{createLogger}=require('./logger');
const {observeSafely}=require('./active');
async function setupApiTelemetry({env=process.env,app,limiter,logger=createLogger({role:'api'})}){
 if(env.METRICS_ENABLED!==undefined&&!['true','false'].includes(env.METRICS_ENABLED))throw new Error('Invalid private metrics mode');
 const enabled=env.METRICS_ENABLED==='true',port=Number(env.METRICS_PORT||9464),host=env.METRICS_HOST||'127.0.0.1';
 if(enabled&&(!Number.isInteger(port)||port<1||port>65535||!['127.0.0.1','0.0.0.0'].includes(host)))throw new Error('Invalid private metrics listener');
 const telemetry=createTelemetry({role:'api',enabled,token:env.METRICS_TOKEN,logger});
 telemetry.setDependencyProvider(()=>{
  const mongo=mongoose.connection.readyState===1?1:0,redis=limiter.mode==='redis'&&limiter.isReady?.()?1:0;
  return{mongo,redis,ready:!app.locals.shuttingDown&&mongo&&(limiter.mode!=='redis'||redis)?1:0};
 });
 try{await telemetry.startServer({host,port});}catch{observeSafely(logger,'log','error','metrics_startup_failed',{code:'METRICS_UNAVAILABLE'});}
 return telemetry;
}
module.exports={setupApiTelemetry};
