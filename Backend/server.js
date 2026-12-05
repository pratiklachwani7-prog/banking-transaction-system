async function main() {
  require('dotenv').config();
  try {
    await require('./src/config/startup').start();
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
