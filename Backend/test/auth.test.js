const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const users = require('../src/models/user.model');
const blacklist = require('../src/models/backlist.model');
const { authMiddleware } = require('../src/middleware/auth.middleware');

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('bearer authentication accepts a valid token and rejects deleted users', async () => {
  const oldFind = users.findById, oldBlacklist = blacklist.findOne;
  process.env.JWT_SECRET = 'test-only-secret';
  blacklist.findOne = async () => null;
  try {
    const token = jwt.sign({ userId: 'user-1' }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const req = { cookies: {}, headers: { authorization: `Bearer ${token}` } };
    let nextCalled = false;
    users.findById = async () => ({ id: 'user-1' });
    await authMiddleware(req, response(), () => { nextCalled = true; });
    assert.equal(nextCalled, true);
    users.findById = async () => null;
    const res = response();
    await authMiddleware(req, res, () => assert.fail('deleted user must not be authenticated'));
    assert.equal(res.statusCode, 401);
  } finally { users.findById = oldFind; blacklist.findOne = oldBlacklist; }
});
