const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Account = require('../models/account.model');
const User = require('../models/user.model');
const Audit = require('../models/audit.model');
const fail = (status, code) => Object.assign(new Error(code), { status, code });
const validId = id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function revision(account) {
  if (!Object.hasOwn(account, 'revision')) return 0;
  if (!Number.isSafeInteger(account.revision) || account.revision < 0) throw fail(409, 'INCOMPATIBLE_DATA');
  return account.revision;
}
function compatible(account) {
  if (account.formatVersion !== 2 || account.currency !== 'INR' || !Number.isSafeInteger(account.balancePaise)
    || !['ACTIVE', 'FROZEN', 'CLOSED'].includes(account.status)
    || !['ordinary', 'system'].includes(account.kind) || (account.kind === 'ordinary' && account.balancePaise < 0)) throw fail(409, 'INCOMPATIBLE_DATA');
  revision(account);
}
async function identity(actor, systemOnly = false, session = null) {
  if (!actor?._id) throw fail(401, 'UNAUTHORIZED');
  const user = await User.findById(actor._id).select('+systemUser').session(session).lean();
  if (!user) throw fail(401, 'UNAUTHORIZED');
  if (systemOnly && !user.systemUser) throw fail(403, 'FORBIDDEN');
  return user;
}
function view(account) {
  return { _id: account._id, user: account.user, status: account.status, currency: account.currency,
    formatVersion: account.formatVersion, kind: account.kind, balancePaise: account.balancePaise,
    revision: revision(account), ...(account.nickname === undefined ? {} : { nickname: account.nickname }), createdAt: account.createdAt };
}
function result(account) {
  return { accountId: String(account._id), status: account.status, revision: revision(account), ...(account.nickname === undefined ? {} : { nickname: account.nickname }) };
}
function validate(operation, input) {
  const allowed = { settings: ['nickname', 'expectedRevision', 'idempotencyKey'], close: ['expectedRevision', 'idempotencyKey'], state: ['status', 'reason', 'expectedRevision', 'idempotencyKey'] }[operation];
  if (!allowed || !input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))
    || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0
    || typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey)) throw fail(400, 'INVALID_REQUEST');
  const parsed = { expectedRevision: input.expectedRevision, idempotencyKey: input.idempotencyKey };
  if (operation === 'settings') {
    if (typeof input.nickname !== 'string' || !input.nickname.trim() || input.nickname.trim().length > 80 || /[\x00-\x1f\x7f]/.test(input.nickname)) throw fail(400, 'INVALID_REQUEST');
    parsed.nickname = input.nickname.trim();
  }
  if (operation === 'state') {
    if (!['ACTIVE', 'FROZEN', 'CLOSED'].includes(input.status) || typeof input.reason !== 'string'
      || input.reason.trim().length < 3 || input.reason.trim().length > 500 || /[\x00-\x1f\x7f]/.test(input.reason)) throw fail(400, 'INVALID_REQUEST');
    parsed.status = input.status; parsed.reason = input.reason.trim();
  }
  return parsed;
}
function replay(event, fingerprint) {
  if (event.fingerprint !== fingerprint) throw fail(409, 'IDEMPOTENCY_CONFLICT');
  return { account: event.result.account, eventId: String(event._id), replayed: true };
}
async function details({ actor, accountId, system = false }) {
  if (!validId(accountId)) throw fail(400, 'INVALID_REQUEST');
  const user = await identity(actor, system);
  const account = await Account.findOne({ _id: accountId, ...(system ? {} : { user: user._id }) }).lean();
  if (!account) throw fail(404, 'ACCOUNT_NOT_FOUND');
  compatible(account);
  return view(account);
}
async function listOwned({actor}) {
  const rows=await Account.find({user:actor._id}).select('_id user status currency formatVersion kind balancePaise revision nickname createdAt').lean();
  return rows.map(account=>{compatible(account);return view(account);});
}
function createLifecycleService({ checkpoint = async () => {} } = {}) {
  return async function execute({ actor, accountId, operation, input }) {
    if (!validId(accountId)) throw fail(400, 'INVALID_REQUEST');
    const parsed = validate(operation, input);
    await Audit.init();
    const eventKey = `account-command:${hash([String(actor?._id), operation, parsed.idempotencyKey])}`;
    const fingerprint = hash([accountId.toLowerCase(), operation, parsed.expectedRevision, parsed.nickname ?? null, parsed.status ?? null, parsed.reason ?? null]);
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
        const user = await identity(actor, operation === 'state', session);
        const account = await Account.findOne({ _id: accountId, ...(operation === 'state' ? {} : { user: user._id }) }).session(session).lean();
        if (!account) throw fail(404, 'ACCOUNT_NOT_FOUND');
        const previous = await Audit.findOne({ eventKey }).session(session).lean();
        if (previous) return replay(previous, fingerprint);
        compatible(account);
        if (account.kind === 'system' || String(account._id) === process.env.SYSTEM_ACCOUNT_ID) throw fail(403, 'PROTECTED_SYSTEM_ACCOUNT');
        const currentRevision = revision(account);
        if (currentRevision !== parsed.expectedRevision) throw fail(409, 'STALE_REVISION');
        if (currentRevision === Number.MAX_SAFE_INTEGER) throw fail(409, 'REVISION_LIMIT');
        const target = operation === 'close' ? 'CLOSED' : parsed.status;
        if (operation === 'settings') {
          if (!['ACTIVE', 'FROZEN'].includes(account.status)) throw fail(409, 'INVALID_TRANSITION');
        } else {
          const valid = (account.status === 'ACTIVE' && ['FROZEN', 'CLOSED'].includes(target)) || (account.status === 'FROZEN' && target === 'ACTIVE');
          if (!valid) throw fail(409, 'INVALID_TRANSITION');
          if (target === 'CLOSED' && account.balancePaise !== 0) throw fail(409, 'NONZERO_BALANCE');
        }
        const nextAccount = { ...account, revision: currentRevision + 1, ...(operation === 'settings' ? { nickname: parsed.nickname } : { status: target }) };
        const actionResult = result(nextAccount);
        const [event] = await Audit.create([{
          eventKey, eventType: operation === 'settings' ? 'ACCOUNT_SETTINGS_CHANGED' : 'ACCOUNT_STATE_CHANGED',
          actor: user._id, actorRole: user.systemUser ? 'system' : 'user', subjectType: 'account', subjectId: account._id,
          fingerprint, result: { account: actionResult, before: result(account) }, ...(parsed.reason ? { reason: parsed.reason } : {}),
        }], { session });
        await checkpoint('claimed');
        const filter = { _id: account._id, formatVersion: 2, kind: 'ordinary', status: account.status,
          ...(target === 'CLOSED' ? { balancePaise: 0 } : {}),
          ...(currentRevision === 0 ? { $or: [{ revision: { $exists: false } }, { revision: 0 }] } : { revision: currentRevision }),
        };
        const update = { $set: { revision: currentRevision + 1, ...(operation === 'settings' ? { nickname: parsed.nickname } : { status: target }) } };
        const changed = await Account.updateOne(filter, update, { session });
        if (changed.modifiedCount !== 1) throw fail(409, 'STALE_REVISION');
        await checkpoint('state-updated');
        await checkpoint('audited');
        return { account: actionResult, eventId: String(event._id), replayed: false };
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 60000, maxCommitTimeMS: 10000 });
    } catch (error) {
      if (error.code === 11000 || error.hasErrorLabel?.('UnknownTransactionCommitResult')) {
        const previous = await Audit.findOne({ eventKey }).read('primary').readConcern('majority').lean();
        if (previous) return replay(previous, fingerprint);
        throw fail(503, 'RETRY_SAME_KEY');
      }
      if (error.hasErrorLabel?.('TransientTransactionError') || error.name === 'MongoOperationTimeoutError') throw fail(503, 'RETRY_SAME_KEY');
      throw error;
    } finally { await session.endSession(); }
  };
}
async function createAccount({ actor }) {
  await Audit.init();
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const user = await identity(actor, false, session);
      const [account] = await Account.create([{ user: user._id, formatVersion: 2, balancePaise: 0, currency: 'INR', kind: 'ordinary', revision: 0 }], { session });
      await Audit.create([{ eventKey: `account-created:${account._id}`, eventType: 'ACCOUNT_CREATED', actor: user._id,
        actorRole: user.systemUser ? 'system' : 'user', subjectType: 'account', subjectId: account._id,
        result: { account: result(account.toObject()), before: null } }], { session });
      return account.toObject();
    }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, timeoutMS: 60000 });
  } finally { await session.endSession(); }
}
module.exports = { execute: createLifecycleService(), createLifecycleService, createAccount, details, listOwned };
