const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startDatabase, stopDatabase } = require('./helpers/database');
const mongoose = require('mongoose');
before(startDatabase);
after(stopDatabase);
test('isolated replica set really rolls back multi-document writes', async () => {
  const rows = mongoose.connection.collection('harness');
  await rows.insertOne({ value: 1 });
  const session = await mongoose.startSession();
  try {
    await assert.rejects(session.withTransaction(async () => {
      await rows.updateOne({}, { $set: { value: 2 } }, { session });
      await rows.insertOne({ value: 3 }, { session });
      throw new Error('controlled rollback');
    }), /controlled rollback/);
    assert.deepEqual((await rows.find({}).toArray()).map(x => x.value), [1]);
  } finally { await session.endSession(); }
});
