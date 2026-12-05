const { reconcile } = require('../services/reconciliation.service');

async function getReconciliation(req, res, next) {
  try {
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(await reconcile());
  } catch (error) {
    if (error.code === 'RECONCILIATION_LIMIT_EXCEEDED') {
      return res.status(503).json({ code: error.code, message: error.message });
    }
    return next(error);
  }
}
module.exports = { getReconciliation };
