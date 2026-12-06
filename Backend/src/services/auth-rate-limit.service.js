const {configuration,createAuthRateLimit}=require('../middleware/auth-rate-limit');
const {createRedisConnection,closeRedis}=require('../config/redis');
async function setupAuthRateLimit(env=process.env){
 const settings=configuration(env);
 if(settings.mode==='disabled')return{mode:'disabled',middleware:createAuthRateLimit(settings),isReady:()=>false,close:async()=>{}};
 const connection=createRedisConnection({url:env.REDIS_URL});
 try{await connection.connect();await connection.ping();return{mode:'redis',middleware:createAuthRateLimit({...settings,client:connection}),isReady:()=>connection.status==='ready',close:()=>closeRedis(connection)};}
 catch{await closeRedis(connection);throw Object.assign(new Error('Configured authentication rate-limit store is unavailable'),{code:'AUTH_RATE_LIMIT_UNAVAILABLE'});}
}
module.exports={setupAuthRateLimit};
