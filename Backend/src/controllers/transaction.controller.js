const { execute } = require('../services/transaction.service');
function handler(operation) {
  return async (req, res, next) => {
    try {
      const result = await execute({ actor: req.user, operation, input: req.body });
      return res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) { return next(error); }
  };
}
module.exports = { createTransaction: handler('transfer'), createInitialFundsTransaction: handler('funding') };
