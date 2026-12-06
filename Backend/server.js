async function main() {
  require('dotenv').config({quiet:true});
  const logger=require('./src/observability/logger').createLogger({role:'api'});
  try {
    const server=await require('./src/config/startup').start({logger});
    const app=require('./src/app');
    const shutdown=require('./src/config/shutdown').createShutdown({server,app,
      closeLimiter:app.locals.closeAuthRateLimit,closeTelemetry:app.locals.closeTelemetry,disconnect:()=>require('mongoose').disconnect()});
    const stop=()=>shutdown().then(()=>logger.log('info','api_stopped')).catch(()=>{logger.log('error','api_shutdown_failed',{code:'SHUTDOWN_DEADLINE'});process.exitCode=1;});
    process.once('SIGTERM',stop);process.once('SIGINT',stop);
    logger.log('info','api_ready');
  } catch {
    // Connection errors may include credentials or hosts; never print their contents.
    logger.log('error','api_startup_failed',{code:'CONFIGURATION_OR_SERVICE_UNAVAILABLE'});
    await require('mongoose').disconnect().catch(() => {});
    process.exitCode = 1;
  }
}
if (require.main === module) main();
module.exports = { main };
