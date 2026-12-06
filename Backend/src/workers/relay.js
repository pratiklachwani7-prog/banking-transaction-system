const {randomUUID}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const outbox=require('../services/outbox.service');
function createRelay({queue,owner=randomUUID(),pollMs=1000,leaseMs=30000,recoveryMs=30000,clock=()=>new Date(),log=()=>{},telemetry}={}){
 if(!queue||typeof queue.add!=='function'||!Number.isSafeInteger(pollMs)||pollMs<1)throw new TypeError('A queue and bounded poll interval are required');
 let stopping=false,loop;const abort=new AbortController();
 const observe=fn=>{try{const result=fn();if(result&&typeof result.then==='function')Promise.resolve(result).catch(()=>{});}catch{/* Telemetry cannot change durable dispatch. */}};
 async function tick(){
  if(stopping)return null;const now=clock();let result='idle';
  try{
  const event=await outbox.leaseEvent({owner,now,leaseMs});if(!event)return null;
  try{
   await queue.add('financial-notification',{eventId:event.eventId},{jobId:event.eventId});
   await outbox.markDispatched({eventId:event.eventId,owner,now:clock(),recoveryMs});
   result='dispatched';return{eventId:event.eventId,status:'dispatched'};
  }catch{
   await outbox.recordDispatchFailure({eventId:event.eventId,owner,now:clock(),errorCode:'QUEUE_UNAVAILABLE'});
   result='retry';observe(()=>log({level:'warn',event:'outbox_publish_retry',eventId:event.eventId,code:'QUEUE_UNAVAILABLE'}));return{eventId:event.eventId,status:'retry'};
  }
  }catch(error){result='error';throw error;}
  finally{observe(()=>telemetry?.observeRelay?.({outcome:result}));observe(()=>telemetry?.relayHeartbeat());}
 }
 function start(){if(loop)return loop;loop=(async()=>{while(!stopping){try{await tick();}catch{observe(()=>log({level:'error',event:'outbox_relay_error',code:'DATABASE_UNAVAILABLE'}));}if(!stopping)await sleep(pollMs,undefined,{signal:abort.signal}).catch(e=>{if(e.name!=='AbortError')throw e;});}})();return loop;}
 async function close(){stopping=true;abort.abort();await loop;}
 return{tick,start,close,isRunning:()=>Boolean(loop)&&!stopping};
}
module.exports={createRelay};
