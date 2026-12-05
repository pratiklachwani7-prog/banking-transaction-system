const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { startDatabase, stopDatabase } = require('./helpers/database');
process.env.JWT_SECRET = 'isolated-auth-test-secret-never-use-in-production';
process.env.NODE_ENV = 'test';
const app = require('../src/app');
const users = require('../src/models/user.model');
const accounts = require('../src/models/account.model');
const blacklist = require('../src/models/backlist.model');
let owner, other, token, otherToken, account;
before(async () => {
  await startDatabase();
  await Promise.all([users.init(), accounts.init(), blacklist.init()]);
  owner = await users.create({ name: 'Fictional Owner', email: 'owner@example.test', password: 'fictional-password' });
  other = await users.create({ name: 'Fictional Other', email: 'other@example.test', password: 'fictional-password' });
  token = jwt.sign({ userId: String(owner._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  otherToken = jwt.sign({ userId: String(other._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  account = await accounts.create({ user: owner._id, formatVersion: 2, balancePaise: 0, currency: 'INR', kind: 'ordinary' });
});
after(stopDatabase);
const bearer = value => ({ Authorization: `Bearer ${value}` });

test('register validates input, normalizes email, ignores privilege injection, hashes password and secures cookies', async () => {
  for (const body of [{}, {email: {$gt: ''}, password: 'fictional-password', name: 'A'}, {email: 'a@example.test', password: 'x', name: 'A'}, {email: 'a@example.test', password: 'x'.repeat(73), name: 'A'}]) {
    await request(app).post('/api/auth/register').send(body).expect(400);
  }
  const response = await request(app).post('/api/auth/register').send({ email: ' NEW@example.test ', name: ' Fictional New ', password: 'fictional-password', systemUser: true }).expect(201);
  assert.equal(response.body.user.email, 'new@example.test');
  assert.equal(response.body.user.password, undefined);
  const cookie = response.headers['set-cookie'][0];
  assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Strict/i); assert.match(cookie, /Max-Age=/i);
  const stored = await users.findById(response.body.user._id).select('+password +systemUser');
  assert.equal(stored.systemUser, false); assert.notEqual(stored.password, 'fictional-password');
  await request(app).post('/api/auth/register').send({ email: 'new@example.test', name: 'A', password: 'fictional-password' }).expect(422);
});

test('login rejects invalid credentials and query objects and supports bearer and cookie sessions', async () => {
  await request(app).post('/api/auth/login').send({email: {$ne: null}, password: 'fictional-password'}).expect(400);
  await request(app).post('/api/auth/login').send({email: owner.email, password: 'incorrect'}).expect(401);
  await request(app).post('/api/auth/login').send({email: 'unknown@example.test', password: 'incorrect'}).expect(401);
  const response = await request(app).post('/api/auth/login').send({email: owner.email, password: 'fictional-password'}).expect(200);
  await request(app).get('/api/accounts/').set(bearer(response.body.token)).expect(200);
  await request(app).get('/api/accounts/').set('Cookie', response.headers['set-cookie']).expect(200);
});

test('authentication rejects absent, malformed, expired, wrong-algorithm, deleted-user and revoked tokens', async () => {
  const deleted = await users.create({name: 'Deleted', email: 'deleted@example.test', password: 'fictional-password'});
  await users.deleteOne({_id: deleted._id});
  const badTokens = ['invalid', jwt.sign({userId: String(owner._id)}, process.env.JWT_SECRET), jwt.sign({userId: String(owner._id)}, process.env.JWT_SECRET, {expiresIn: -1}), jwt.sign({userId: String(owner._id)}, process.env.JWT_SECRET, {algorithm: 'HS384', expiresIn: '1h'}), jwt.sign({userId: String(deleted._id)}, process.env.JWT_SECRET, {expiresIn: '1h'})];
  badTokens.push(jwt.sign({userId: String(owner._id)}, process.env.JWT_SECRET, {expiresIn: '4d'}));
  badTokens.push(jwt.sign({userId: String(owner._id), exp: Math.floor(Date.now() / 1000) + 3600}, process.env.JWT_SECRET, {noTimestamp: true}));
  badTokens.push(jwt.sign({userId: String(owner._id), iat: Math.floor(Date.now() / 1000) + 3600}, process.env.JWT_SECRET, {expiresIn: '1h'}));
  await request(app).get('/api/accounts/').expect(401);
  await request(app).get('/api/accounts/').set('Authorization', `Basic ${token}`).expect(401);
  for (const invalid of badTokens) await request(app).get('/api/accounts/').set(bearer(invalid)).expect(401);
  await request(app).get('/api/accounts/').set('Cookie', `token=${token}`).set(bearer('invalid')).expect(401);
  const revoked = jwt.sign({userId: String(owner._id), jti: 'revoked'}, process.env.JWT_SECRET, {expiresIn: '1h'});
  await blacklist.create({token: revoked});
  await request(app).get('/api/accounts/').set(bearer(revoked)).expect(401);
});

test('account access is owner-scoped and client values cannot grant balances or system accounts', async () => {
  const listed = await request(app).get('/api/accounts/').set(bearer(otherToken)).expect(200);
  assert.ok(listed.body.accounts.every(a => a.user === String(other._id)));
  await request(app).get(`/api/accounts/balance/${account._id}`).set(bearer(otherToken)).expect(404);
  await request(app).get('/api/accounts/balance/not-an-id').set(bearer(token)).expect(400);
  const balance = await request(app).get(`/api/accounts/balance/${account._id}`).set(bearer(token)).expect(200);
  assert.equal(balance.body.balancePaise, 0);
  const created = await request(app).post('/api/accounts/').set(bearer(otherToken)).send({user: owner._id, kind: 'system', balancePaise: 100000}).expect(201);
  assert.equal(created.body.account.user, String(other._id));
  assert.equal(created.body.account.kind, 'ordinary'); assert.equal(created.body.account.balancePaise, 0);
  await request(app).post('/api/transactions/system/initial-funds').set(bearer(token)).send({}).expect(403);
});

test('legacy account balance fails closed without changing records', async () => {
  const id = new mongoose.Types.ObjectId();
  await accounts.collection.insertOne({_id: id, user: owner._id, currency: 'INR', status: 'ACTIVE'});
  await request(app).get(`/api/accounts/balance/${id}`).set(bearer(token)).expect(409);
  assert.equal((await accounts.collection.findOne({_id: id})).formatVersion, undefined);
});

test('system authorization accepts the persisted role and rejects deleted system users', async () => {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { authSystemUserMiddleware } = require('../src/middleware/auth.middleware');
  const probe = express();
  probe.use(cookieParser());
  probe.get('/role', authSystemUserMiddleware, (req, res) => res.json({ authorized: true }));
  const system = await users.create({name: 'Fictional Issuer', email: 'issuer@example.test', password: 'fictional-password', systemUser: true});
  const systemToken = jwt.sign({userId: String(system._id)}, process.env.JWT_SECRET, {expiresIn: '1h'});
  await request(probe).get('/role').set(bearer(systemToken)).expect(200);
  await request(probe).get('/role').set('Cookie', `token=${systemToken}`).expect(200);
  await request(probe).get('/role').set(bearer(token)).expect(403);
  await users.deleteOne({_id: system._id});
  await request(probe).get('/role').set(bearer(systemToken)).expect(401);
});

test('balance reads reject corrupted currency, account kind and negative ordinary balance', async () => {
  for (const invalid of [{currency: 'USD'}, {kind: 'unknown'}, {balancePaise: -1}]) {
    await accounts.collection.updateOne({_id: account._id}, {$set: invalid});
    await request(app).get(`/api/accounts/balance/${account._id}`).set(bearer(token)).expect(409);
    await accounts.collection.updateOne({_id: account._id}, {$set: {currency: 'INR', kind: 'ordinary', balancePaise: 0}});
  }
});

test('logout is repeatable, revokes supported sessions and rejects cross-origin cookie writes', async () => {
  const temporary = jwt.sign({userId: String(other._id), jti: 'logout'}, process.env.JWT_SECRET, {expiresIn: '1h'});
  await request(app).post('/api/accounts/').set('Cookie', `token=${temporary}`).set('Origin', 'https://attacker.invalid').send({}).expect(403);
  await request(app).post('/api/auth/logout').expect(200);
  await request(app).post('/api/auth/logout').set(bearer(temporary)).expect(200);
  await request(app).post('/api/auth/logout').set(bearer(temporary)).expect(200);
  await request(app).get('/api/accounts/').set(bearer(temporary)).expect(401);
});

test('production session cookies require HTTPS and malformed JSON errors are sanitized', async () => {
  process.env.NODE_ENV = 'production';
  try {
    const response = await request(app).post('/api/auth/login').send({email: owner.email, password: 'fictional-password'}).expect(200);
    assert.match(response.headers['set-cookie'][0], /; Secure/i);
  } finally { process.env.NODE_ENV = 'test'; }
  const response = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{').expect(400);
  assert.equal(response.body.error, undefined); assert.equal(response.body.stack, undefined);
});
