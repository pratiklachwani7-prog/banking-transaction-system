const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const Account = require('../models/account.model');
const Transaction = require('../models/transaction.model');
const Ledger = require('../models/ledger.model');
const User = require('../models/user.model');
const Audit = require('../models/audit.model');
const { recordFinancial } = require('./audit.service');
const MAX_AMOUNT_PAISE = 1000000000000;
function fail(status, code) { return Object.assign(new Error(code), { status, code }); }
const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
function validate(input, operation) {
  const allowed = operation === 'funding' ? ['toAccount', 'amountPaise', 'idempotencyKey'] : ['fromAccount', 'toAccount', 'amountPaise', 'idempotencyKey'];
  if (!input || !['transfer', 'funding'].includes(operation)
    || !validId(input.toAccount) || (operation === 'transfer' && !validId(input.fromAccount))
    || !Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0 || input.amountPaise > MAX_AMOUNT_PAISE
    || typeof input.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(input.idempotencyKey)
    || Object.keys(input).some(key => !allowed.includes(key))) throw fail(400, 'INVALID_REQUEST');
}
async function requireFinancialIndexes() {
  const indexes = await Transaction.collection.indexes();
  if (indexes.some(index => index.unique && Object.keys(index.key).length === 1 && index.key.idempotencyKey)) throw fail(409, 'INCOMPATIBLE_DATA');
  const scoped = indexes.some(index => index.unique && JSON.stringify(index.key) === JSON.stringify({ actor: 1, operation: 1, idempotencyKey: 1 }));
  const paired = (await Ledger.collection.indexes()).some(index => index.unique && JSON.stringify(index.key) === JSON.stringify({ transaction: 1, type: 1 }));
  if (!scoped || !paired) throw fail(503, 'FINANCIAL_INDEXES_NOT_READY');
}
async function rejectLegacy(session) {
  for (const model of [Account, Transaction, Ledger]) {
    if (await model.exists({ formatVersion: { $ne: 2 } }).session(session)) throw fail(409, 'INCOMPATIBLE_DATA');
  }
}
function compatible(a) {
  return a && a.formatVersion === 2 && a.currency === 'INR' && Number.isSafeInteger(a.balancePaise)
    && ['ordinary', 'system'].includes(a.kind) && (a.kind === 'system' || a.balancePaise >= 0);
}
function replay(row, fingerprint) {
  if (row.fingerprint !== fingerprint) throw fail(409, 'IDEMPOTENCY_CONFLICT');
  return { transaction: row, replayed: true };
}
// Constructor-injected checkpoint supports isolated failures; never derived from HTTP input.
function createFinancialService({ checkpoint = async () => {} } = {}) {
  return async function execute({ actor, operation = 'transfer', input }) {
    validate(input, operation);
    if (!actor?._id) throw fail(401, 'UNAUTHORIZED');
    await requireFinancialIndexes();
    await Audit.init();
    if (operation === 'funding') {
      const issuer = await User.findById(actor._id).select('+systemUser');
      if (!issuer?.systemUser) throw fail(403, 'FORBIDDEN');
      if (!validId(process.env.SYSTEM_ACCOUNT_ID)) throw fail(503, 'SYSTEM_ACCOUNT_NOT_CONFIGURED');
    }
    const fromAccount = (operation === 'funding' ? process.env.SYSTEM_ACCOUNT_ID : input.fromAccount).toLowerCase();
    const toAccount = input.toAccount.toLowerCase();
    if (fromAccount === toAccount) throw fail(400, 'INVALID_REQUEST');
    const fingerprint = createHash('sha256').update(JSON.stringify([operation, fromAccount, toAccount, input.amountPaise, 'INR'])).digest('hex');
    const key = { actor: actor._id, operation, idempotencyKey: input.idempotencyKey, formatVersion: 2 };
    const session = await mongoose.startSession();
    try {
      return await session.withTransaction(async () => {
        await rejectLegacy(session);
        const previous = await Transaction.findOne(key).session(session).lean();
        if (previous) return replay(previous, fingerprint);
        const from = await Account.findOne({ _id: fromAccount, user: actor._id }).session(session).lean();
        if (!from) throw fail(404, 'ACCOUNT_NOT_FOUND');
        const to = await Account.findById(toAccount).session(session).lean();
        if (!to) throw fail(404, 'ACCOUNT_NOT_FOUND');
        if (!compatible(from) || !compatible(to)) throw fail(409, 'INCOMPATIBLE_DATA');
        if (from.status !== 'ACTIVE' || to.status !== 'ACTIVE') throw fail(409, 'ACCOUNT_UNAVAILABLE');
        if (to.kind !== 'ordinary' || (operation === 'transfer' && from.kind !== 'ordinary')
          || (operation === 'funding' && from.kind !== 'system')) throw fail(403, 'FORBIDDEN_ACCOUNT_KIND');
        const [transaction] = await Transaction.create([{
          ...key, fromAccount, toAccount, amountPaise: input.amountPaise,
          currency: 'INR', fingerprint, status: 'COMPLETED',
        }], { session });
        await checkpoint('claimed');
        const debit = await Account.updateOne({
          _id: fromAccount, user: actor._id, formatVersion: 2, status: 'ACTIVE',
          balancePaise: { $gte: operation === 'funding' ? -Number.MAX_SAFE_INTEGER + input.amountPaise : input.amountPaise },
        }, { $inc: { balancePaise: -input.amountPaise } }, { session });
        if (debit.modifiedCount !== 1) throw fail(409, operation === 'funding' ? 'BALANCE_LIMIT' : 'INSUFFICIENT_FUNDS');
        await checkpoint('debited');
        const credit = await Account.updateOne({
          _id: toAccount, formatVersion: 2, status: 'ACTIVE',
          balancePaise: { $lte: Number.MAX_SAFE_INTEGER - input.amountPaise },
        }, { $inc: { balancePaise: input.amountPaise } }, { session });
        if (credit.modifiedCount !== 1) throw fail(409, 'BALANCE_LIMIT');
        await checkpoint('credited');
        await Ledger.create([{ formatVersion: 2, transaction: transaction._id, account: fromAccount, type: 'DEBIT', currency: 'INR', amountPaise: input.amountPaise }], { session });
        await checkpoint('debit-ledger');
        await Ledger.create([{ formatVersion: 2, transaction: transaction._id, account: toAccount, type: 'CREDIT', currency: 'INR', amountPaise: input.amountPaise }], { session });
        await checkpoint('credit-ledger');
        const author = await User.findById(actor._id).select('+systemUser').session(session);
        if (!author) throw fail(401,'UNAUTHORIZED');
        await recordFinancial({transaction,actorRole:author.systemUser?'system':'user',session});
        await checkpoint('audited');
        return { transaction: transaction.toObject(), replayed: false };
      }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, maxCommitTimeMS: 10000, timeoutMS: 60000 });
    } catch (error) {
      // Driver retries conflicts and uncertain commits within a bounded time budget.
      // Resolve duplicate claims/unknown commits only by this actor's same key.
      if (error.code === 11000 || error.hasErrorLabel?.('UnknownTransactionCommitResult')) {
        const previous = await Transaction.findOne(key).read('primary').readConcern('majority').lean();
        if (previous) return replay(previous, fingerprint);
        throw fail(503, 'RETRY_SAME_KEY');
      }
      if (error.hasErrorLabel?.('TransientTransactionError') || error.name === 'MongoOperationTimeoutError') throw fail(503, 'RETRY_SAME_KEY');
      throw error;
    } finally { await session.endSession(); }
  };
}
module.exports = { execute: createFinancialService(), createFinancialService, MAX_AMOUNT_PAISE };
