const Redis=require('ioredis');
function validateRedisUrl(value){
 let url;try{url=new URL(value);}catch{throw new Error('A Redis URL is required');}
 if(!['redis:','rediss:'].includes(url.protocol)||!url.hostname)throw new Error('Invalid Redis configuration');
 return value;
}
function createRedisConnection({url,role='producer'}={}){
 validateRedisUrl(url);if(!['producer','worker'].includes(role))throw new Error('Invalid Redis role');
 const connection=new Redis(url,{lazyConnect:true,enableOfflineQueue:role==='worker',maxRetriesPerRequest:role==='worker'?null:1,
  // Connection recovery is ongoing; producer commands remain bounded and never queue offline.
  connectTimeout:2000,commandTimeout:role==='worker'?undefined:2000,retryStrategy:attempt=>Math.min(5000,100*2**Math.min(attempt,6))});
 // Redis connection errors can contain host/credential metadata; callers log stable codes only.
 connection.on('error',()=>{});return connection;
}
async function closeRedis(connection){if(!connection)return;let timer;try{await Promise.race([connection.quit(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Redis shutdown deadline')),2000);})]);}catch{connection.disconnect();}finally{clearTimeout(timer);}}
module.exports={validateRedisUrl,createRedisConnection,closeRedis};
