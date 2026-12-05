async function main() {
  require('dotenv').config();
  try {
    const server=await require('./src/config/startup').start();
    const app=require('./src/app');
    const shutdown=require('./src/config/shutdown').createShutdown({server,app,
      closeLimiter:app.locals.closeAuthRateLimit,disconnect:()=>require('mongoose').disconnect()});
    const stop=()=>shutdown().then(()=>console.log('Banking simulation server stopped')).catch(()=>{console.error('Server shutdown failed');process.exitCode=1;});
    process.once('SIGTERM',stop);process.once('SIGINT',stop);
    console.log('Banking simulation server is ready');
  } catch {
    // Connection errors may include credentials or hosts; never print their contents.
    console.error('Server startup failed: check configuration, database and index readiness');
    await require('mongoose').disconnect().catch(() => {});
    process.exitCode = 1;
  }
}
if (require.main === module) main();
module.exports = { main };
