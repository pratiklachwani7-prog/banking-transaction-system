const { execute } = require('../services/transaction.service');
function handler(operation) {
  return async (req, res, next) => {
    try {
      const result = await execute({ actor: req.user, operation, input: req.body,requestId:req.requestId });
      return res.status(result.replayed ? 200 : 201).json(result);
    } catch (error) { return next(error); }
  };
}
async function reverseTransaction(req,res,next) {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).some(key=>!['reason','idempotencyKey'].includes(key))) {
      throw Object.assign(new Error('INVALID_REQUEST'),{status:400,code:'INVALID_REQUEST'});
    }
    const result=await execute({actor:req.user,operation:'reversal',input:{...req.body,originalId:req.params.transactionId},requestId:req.requestId});
    return res.status(result.replayed?200:201).json(result);
  } catch(error) { return next(error); }
}
module.exports = { createTransaction: handler('transfer'), createInitialFundsTransaction: handler('funding'), reverseTransaction };
