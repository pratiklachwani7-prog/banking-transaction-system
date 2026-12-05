const mongoose = require('mongoose');
const accounts = require('../models/account.model');
async function createAccountController(req, res) {
  const account = await accounts.create({ user: req.user._id, formatVersion: 2, balancePaise: 0, currency: 'INR', kind: 'ordinary' });
  return res.status(201).json({ account });
}
async function getUserAccountsController(req, res) {
  return res.status(200).json({ accounts: await accounts.find({ user: req.user._id }).lean() });
}
async function getAccountBalanceController(req, res) {
  if (!mongoose.isObjectIdOrHexString(req.params.accountId)) return res.status(400).json({ message: 'Invalid account ID' });
  const account = await accounts.findOne({ _id: req.params.accountId, user: req.user._id }).lean();
  if (!account) return res.status(404).json({ message: 'Account not found' });
  if (account.formatVersion !== 2 || !Number.isSafeInteger(account.balancePaise) || account.currency !== 'INR'
    || !['ordinary', 'system'].includes(account.kind) || (account.kind === 'ordinary' && account.balancePaise < 0)) {
    return res.status(409).json({ code: 'INCOMPATIBLE_DATA', message: 'Account data requires an integrity review or separately approved migration' });
  }
  return res.status(200).json({ accountId: account._id, balancePaise: account.balancePaise, currency: account.currency });
}
module.exports = { createAccountController, getUserAccountsController, getAccountBalanceController };
