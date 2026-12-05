const mongoose = require('mongoose');
const accounts = require('../models/account.model');
const lifecycle = require('../services/account-lifecycle.service');
async function createAccountController(req, res) {
  const account = await lifecycle.createAccount({ actor: req.user });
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
async function getAccountDetailsController(req, res) {
  return res.status(200).set('Cache-Control', 'no-store').json({ account: await lifecycle.details({ actor: req.user, accountId: req.params.accountId }) });
}
function command(operation) {
  return async (req, res) => {
    const outcome = await lifecycle.execute({ actor: req.user, accountId: req.params.accountId, operation, input: req.body });
    return res.status(200).set('Cache-Control', 'no-store').json(outcome);
  };
}
async function getAdminAccountController(req, res) {
  return res.status(200).set('Cache-Control', 'no-store').json({ account: await lifecycle.details({ actor: req.user, accountId: req.params.accountId, system: true }) });
}
module.exports = { createAccountController, getUserAccountsController, getAccountBalanceController, getAccountDetailsController,
  updateSettingsController: command('settings'), closeAccountController: command('close'), setAccountStateController: command('state'), getAdminAccountController };
