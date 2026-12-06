const {createHmac}=require('node:crypto');
const {validateRedisUrl}=require('../config/redis');
const LUA=`local allowed=1; local maximum=0; local ttl=0; for i,key in ipairs(KEYS) do local count=redis.call('INCR',key); if count==1 then redis.call('PEXPIRE',key,ARGV[2]); end; if count>tonumber(ARGV[1]) then allowed=0; end; if count>maximum then maximum=count; end; local remaining=redis.call('PTTL',key); if remaining>ttl then ttl=remaining; end; end; return {allowed,maximum,ttl}`;
function configuration(env=process.env){
 const mode=env.AUTH_RATE_LIMIT_MODE||(env.NODE_ENV==='production'?'redis':'disabled');
 if(!['disabled','redis'].includes(mode))throw new Error('Invalid authentication rate-limit mode');
 const limit=Number(env.AUTH_RATE_LIMIT_MAX||10),windowMs=Number(env.AUTH_RATE_LIMIT_WINDOW_MS||60000),prefix=env.REDIS_KEY_PREFIX||'bank';
 if(!Number.isSafeInteger(limit)||limit<1||limit>1000||!Number.isSafeInteger(windowMs)||windowMs<100||windowMs>3600000||!/^[A-Za-z0-9_-]{1,64}$/.test(prefix))throw new Error('Invalid authentication rate-limit bounds');
 const secret=env.AUTH_RATE_LIMIT_SECRET||env.JWT_SECRET;
 if(mode==='redis'){validateRedisUrl(env.REDIS_URL);if(typeof secret!=='string'||Buffer.byteLength(secret)<32)throw new Error('A private rate-limit hashing secret is required');}
 return{mode,limit,windowMs,prefix,secret};
}
function identityKeys({ip,email,secret,prefix='bank'}){
 const hash=value=>createHmac('sha256',secret).update(JSON.stringify(value)).digest('hex');
 const normalized=typeof email==='string'?email.trim().toLowerCase().slice(0,254):'';
 return[`${prefix}:auth:${hash(['ip',String(ip||'unknown')])}`,`${prefix}:auth:${hash(['identity',normalized||String(ip||'unknown')])}`];
}
function createAuthRateLimit({mode='disabled',client,secret,limit=10,windowMs=60000,prefix='bank'}={}){
 if(!['disabled','redis'].includes(mode)||!Number.isSafeInteger(limit)||limit<1||!Number.isSafeInteger(windowMs)||windowMs<1)throw new Error('Invalid limiter configuration');
 if(mode==='redis'&&(!client||typeof secret!=='string'||Buffer.byteLength(secret)<32))throw new Error('Configured Redis limiter requires client and private secret');
 return async(req,res,next)=>{
  if(mode==='disabled')return next();
  try{
   const keys=identityKeys({ip:req.ip,email:req.body?.email,secret,prefix});
   const result=await client.eval(LUA,keys.length,...keys,String(limit),String(windowMs));
   if(!Array.isArray(result)||result.length!==3||![0,1].includes(Number(result[0]))||!Number.isFinite(Number(result[2])))throw new Error('Invalid limiter response');
   if(Number(result[0])===1)return next();
   res.set('Cache-Control','no-store');res.set('Retry-After',String(Math.max(1,Math.ceil(Number(result[2])/1000))));
   return res.status(429).json({code:'AUTH_RATE_LIMITED',message:'Too many authentication attempts; try again later'});
  }catch{
   res.set('Cache-Control','no-store');return res.status(503).json({code:'AUTH_RATE_LIMIT_UNAVAILABLE',message:'Authentication is temporarily unavailable'});
  }
 };
}
module.exports={configuration,identityKeys,createAuthRateLimit,LUA};
