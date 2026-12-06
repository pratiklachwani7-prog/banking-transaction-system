// Never loads .env or accepts an application URI. Every process owns a disposable server.
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const fs=require('node:fs');
let replica;
async function startDatabase() {
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || '8.3.4',
      systemBinary: process.env.MONGOMS_SYSTEM_BINARY || (fs.existsSync('C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe') ? 'C:/Program Files/MongoDB/Server/8.3/bin/mongod.exe' : undefined), checkMD5: false },
    replSet: { count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: [{ ip: '127.0.0.1', launchTimeout: 60000 }],
  });
  const uri = replica.getUri('bank_integrity_test');
  if (!uri.startsWith('mongodb://127.0.0.1:') || !uri.includes('/bank_integrity_test?')) {
    await replica.stop();
    throw new Error('Refusing non-isolated test database');
  }
  await mongoose.connect(uri, { autoIndex: true });
  return { mongoose, uri };
}
async function stopDatabase() {
  await mongoose.disconnect();
  if (replica) await replica.stop();
}
module.exports = { startDatabase, stopDatabase };
