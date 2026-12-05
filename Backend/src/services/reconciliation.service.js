const mongoose = require('mongoose');
const accounts = require('../models/account.model');
const transactions = require('../models/transaction.model');
const ledger = require('../models/ledger.model');
const audits = require('../models/audit.model');
const { MAX_AMOUNT_PAISE } = require('./transaction.service');

const DEFAULT_LIMIT = 10000;
const id = value => value == null ? null : String(value);
const money = value => Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_PAISE;

function analyze(accountRows, transactionRows, ledgerRows, auditRows = []) {
  const issues = [];
  const add = (code, details) => issues.push({ code, ...details });
  const byAccount = new Map(accountRows.map(row => [id(row._id), row]));
  const byTransaction = new Map(transactionRows.map(row => [id(row._id), row]));
  const byAudit = new Map(auditRows.map(row => [id(row._id), row]));
  const reversalCounts = new Map();
  for (const row of transactionRows) if (row.operation === 'reversal') reversalCounts.set(id(row.reversalOf),(reversalCounts.get(id(row.reversalOf)) || 0)+1);
  const pairs = new Map();
  const balances = new Map();
  let debit = 0n, credit = 0n;

  for (const [collection, rows] of [['accounts', accountRows], ['transactions', transactionRows], ['ledger', ledgerRows]]) {
    for (const row of rows) {
      if (row.formatVersion !== 2) add('LEGACY_RECORD', { collection, recordId: id(row._id) });
    }
  }
  for (const row of accountRows) {
    const accountId = id(row._id);
    if (!Number.isSafeInteger(row.balancePaise) || row.currency !== 'INR' || !['ordinary', 'system'].includes(row.kind)) {
      add('INVALID_ACCOUNT', { accountId });
    }
    if (row.kind === 'ordinary' && row.balancePaise < 0) add('NEGATIVE_BALANCE', { accountId });
  }
  for (const row of ledgerRows) {
    const ledgerId = id(row._id), accountId = id(row.account), transactionId = id(row.transaction);
    if (!byAccount.has(accountId)) add('MISSING_ACCOUNT', { collection: 'ledger', recordId: ledgerId, accountId });
    if (!byTransaction.has(transactionId)) add('ORPHAN_LEDGER_ENTRY', { ledgerId, transactionId });
    if (!pairs.has(transactionId)) pairs.set(transactionId, []);
    pairs.get(transactionId).push(row);
    if (row.formatVersion !== 2 || !money(row.amountPaise) || !['DEBIT', 'CREDIT'].includes(row.type) || row.currency !== 'INR') {
      add('INVALID_LEDGER_ENTRY', { ledgerId });
      continue;
    }
    const amount = BigInt(row.amountPaise);
    if (row.type === 'DEBIT') debit += amount; else credit += amount;
    balances.set(accountId, (balances.get(accountId) || 0n) + (row.type === 'DEBIT' ? -amount : amount));
  }
  for (const row of transactionRows) {
    const transactionId = id(row._id), fromId = id(row.fromAccount), toId = id(row.toAccount);
    const from = byAccount.get(fromId), to = byAccount.get(toId);
    if (!from) add('MISSING_ACCOUNT', { collection: 'transactions', recordId: transactionId, accountId: fromId });
    if (!to) add('MISSING_ACCOUNT', { collection: 'transactions', recordId: transactionId, accountId: toId });
    if (row.formatVersion !== 2 || !money(row.amountPaise) || row.currency !== 'INR' || row.status !== 'COMPLETED' || fromId === toId ||
        !['transfer', 'funding', 'reversal'].includes(row.operation) ||
        !row.actor || (row.operation !== 'reversal' && from && id(from.user) !== id(row.actor)) ||
        (from && from.kind !== (row.operation === 'funding' ? 'system' : 'ordinary')) || (to && to.kind !== 'ordinary')) {
      add('INVALID_TRANSACTION', { transactionId });
    }
    if (row.operation === 'reversal') {
      const original = byTransaction.get(id(row.reversalOf));
      if (!original || original.formatVersion !== 2 || original.operation !== 'transfer' || original.status !== 'COMPLETED'
        || !money(original.amountPaise) || original.currency !== 'INR' || original.reversalOf
        || id(original.fromAccount) !== toId || id(original.toAccount) !== fromId
        || original.amountPaise !== row.amountPaise || reversalCounts.get(id(row.reversalOf)) !== 1) {
        add('INVALID_REVERSAL',{transactionId,originalTransactionId:id(row.reversalOf)});
      }
      const evidence = byAudit.get(id(row.authorizationAudit));
      if (!evidence || evidence.eventType !== 'TRANSACTION_REVERSED' || evidence.actorRole !== 'system'
        || id(evidence.actor) !== id(row.actor) || evidence.subjectType !== 'transaction'
        || id(evidence.subjectId) !== transactionId || id(evidence.transaction) !== transactionId
        || evidence.eventKey !== `financial:${transactionId}`) {
        add('INVALID_REVERSAL_AUTHORIZATION',{transactionId,auditId:id(row.authorizationAudit)});
      }
    } else if (row.reversalOf || row.authorizationAudit) add('INVALID_TRANSACTION',{transactionId});
    const entries = pairs.get(transactionId) || [];
    const matches = (entry, type, accountId) => entry.formatVersion === 2 && entry.type === type &&
      id(entry.account) === accountId && entry.amountPaise === row.amountPaise && entry.currency === 'INR';
    if (entries.length !== 2 || entries.filter(entry => matches(entry, 'DEBIT', fromId)).length !== 1 ||
        entries.filter(entry => matches(entry, 'CREDIT', toId)).length !== 1) {
      add('LEDGER_PAIR_MISMATCH', { transactionId, entryCount: entries.length });
    }
  }
  for (const row of accountRows) {
    if (!Number.isSafeInteger(row.balancePaise)) continue;
    const accountId = id(row._id), expected = balances.get(accountId) || 0n;
    if (BigInt(row.balancePaise) !== expected) {
      add('ACCOUNT_BALANCE_MISMATCH', { accountId, storedBalancePaise: String(row.balancePaise), ledgerBalancePaise: expected.toString() });
    }
  }
  if (debit !== credit) add('GLOBAL_LEDGER_IMBALANCE', { differencePaise: (credit - debit).toString() });
  return {
    complete: true,
    healthy: issues.length === 0,
    checkedAt: new Date().toISOString(),
    counts: { accounts: accountRows.length, transactions: transactionRows.length, ledgerEntries: ledgerRows.length },
    totals: { debitPaise: debit.toString(), creditPaise: credit.toString() },
    issues,
  };
}

async function reconcile({ limit = DEFAULT_LIMIT, auditLimit = limit } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50000) throw new RangeError('Invalid reconciliation limit');
  if (!Number.isSafeInteger(auditLimit) || auditLimit < 1 || auditLimit > 50000) throw new RangeError('Invalid audit evidence limit');
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const rows = [];
      // Sequential operations in one snapshot: parallel session operations are unsupported.
      for (const model of [accounts, transactions, ledger]) {
        const result = await model.collection.find({}, { session, maxTimeMS: 10000 }).limit(limit + 1).toArray();
        if (result.length > limit) {
          const error = new Error('Reconciliation scan limit exceeded; no complete report is available');
          error.status = 503; error.code = 'RECONCILIATION_LIMIT_EXCEEDED';
          throw error;
        }
        rows.push(result);
      }
      const auditIds = [...new Map(rows[1].filter(row=>row.operation==='reversal' && row.authorizationAudit instanceof mongoose.Types.ObjectId).map(row=>[String(row.authorizationAudit),row.authorizationAudit])).values()];
      if (auditIds.length > auditLimit) throw Object.assign(new Error('Reconciliation audit evidence limit exceeded'),{status:503,code:'RECONCILIATION_LIMIT_EXCEEDED'});
      const evidence = auditIds.length ? await audits.collection.find({_id:{$in:auditIds}},{session,maxTimeMS:10000}).limit(auditLimit+1).toArray() : [];
      if (evidence.length > auditLimit) throw Object.assign(new Error('Reconciliation audit evidence limit exceeded'),{status:503,code:'RECONCILIATION_LIMIT_EXCEEDED'});
      return analyze(...rows,evidence);
    }, { readConcern: { level: 'snapshot' }, readPreference: 'primary', maxCommitTimeMS: 10000, timeoutMS:30000 });
  } finally { await session.endSession(); }
}
module.exports = { reconcile };
