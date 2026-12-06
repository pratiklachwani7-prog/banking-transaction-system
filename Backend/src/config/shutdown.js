// Stop accepting requests first; admitted financial transactions drain before dependencies close.
function createShutdown({server,app,closeLimiter=async()=>{},closeTelemetry=async()=>{},disconnect,timeoutMs=10000}){
 let closing;
 return()=>{
  if(closing)return closing;
  app.locals.shuttingDown=true;
  closing=(async()=>{
   let timer,idleSweep;
   try{
    await new Promise((resolve,reject)=>{
     timer=setTimeout(()=>{server.closeAllConnections();reject(new Error('HTTP shutdown deadline'));},timeoutMs);
     server.close(error=>error?reject(error):resolve());
     server.closeIdleConnections?.();
     // A connection that was active at close() can become idle after its response finishes.
     idleSweep=setInterval(()=>server.closeIdleConnections?.(),25);
     idleSweep.unref();
    });
   }finally{
    clearTimeout(timer);
    clearInterval(idleSweep);
    try{await closeTelemetry();}finally{try{await closeLimiter();}finally{await disconnect();}}
   }
  })();
  return closing;
 };
}
module.exports={createShutdown};
