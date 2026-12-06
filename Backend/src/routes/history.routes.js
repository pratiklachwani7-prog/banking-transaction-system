const router = require('express').Router();
const {authMiddleware} = require('../middleware/auth.middleware');
const history = require('../controllers/history.controller');
router.get('/accounts/:accountId/transactions/summary',authMiddleware,history.summary);
router.get('/accounts/:accountId/transactions/statement',authMiddleware,history.statement);
router.get('/accounts/:accountId/transactions',authMiddleware,history.list);
router.get('/transactions/:transactionId',authMiddleware,history.detail);
module.exports = router;
