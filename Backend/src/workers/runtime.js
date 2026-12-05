const mongoose=require('mongoose');
const {createRedisConnection,closeRedis}=require('../config/redis');
const outbox=require('../services/outbox.service');
const {createQueue,createWorker}=require('./queue');
const {createRelay}=require('./relay');
const log=value=>process.stdout.write(`${JSON.stringify(value)}\n`);
async function startRuntime({role,env=process.env}={}){
 if(!['relay','worker'].includes(role))throw new Error('Invalid worker role');
 if(typeof env.MONGODB_URI!=='string'||!/^mongodb(?:\+srv)?:\/\//.test(env.MONGODB_URI))throw new Error('MongoDB configuration required');
 const connection=createRedisConnection({url:env.REDIS_URL,role:role==='worker'?'worker':'producer'});
 let component;
 try{
  await mongoose.connect(env.MONGODB_URI,{serverSelectionTimeoutMS:10000});await outbox.initializeOutbox();
  await connection.connect();
  if(role==='worker'){component=createWorker({connection,prefix:env.REDIS_KEY_PREFIX||'bank',log});await component.waitUntilReady();}
  else{const queue=createQueue({connection,prefix:env.REDIS_KEY_PREFIX||'bank',log});await queue.waitUntilReady();const relay=createRelay({queue,log});relay.start();component={close:async()=>{await relay.close();await queue.close();}};}
  log({level:'info',event:`${role}_ready`});
  let closing=false;
  return{close:async()=>{if(closing)return;closing=true;let timer;try{await Promise.race([component.close(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Worker shutdown deadline')),10000);})]);}finally{clearTimeout(timer);await closeRedis(connection);await mongoose.disconnect();}}};
 }catch(error){await component?.close().catch(()=>{});await closeRedis(connection);await mongoose.disconnect();throw error;}
}
async function main(role){
 require('dotenv').config({quiet:true});let runtime;
 try{runtime=await startRuntime({role});}catch{log({level:'error',event:`${role}_startup_failed`,code:'CONFIGURATION_OR_SERVICE_UNAVAILABLE'});process.exitCode=1;return;}
 const shutdown=()=>runtime.close().then(()=>log({level:'info',event:`${role}_stopped`})).catch(()=>{log({level:'error',event:`${role}_shutdown_failed`,code:'SHUTDOWN_DEADLINE'});process.exitCode=1;});
 process.once('SIGINT',shutdown);process.once('SIGTERM',shutdown);
}
module.exports={startRuntime,main};
