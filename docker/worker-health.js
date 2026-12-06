// A separate probe confirms each container can reach its required services.
// Actual asynchronous completion is verified separately; this is not a job-delivery guarantee.
const mongoose=require('mongoose');
const Redis=require('ioredis');
const timeout=setTimeout(()=>process.exit(1),4000);
let redis;
(async()=>{
 try{
  await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:2500});
  await mongoose.connection.db.admin().ping();
  redis=new Redis(process.env.REDIS_URL,{lazyConnect:true,enableOfflineQueue:false,connectTimeout:2500,retryStrategy:()=>null});
  redis.on('error',()=>{});
  await redis.connect();
  if(await redis.ping()!=='PONG')throw new Error('Redis unavailable');
 }catch{process.exitCode=1;}
 finally{redis?.disconnect();await mongoose.disconnect();clearTimeout(timeout);}
})();
