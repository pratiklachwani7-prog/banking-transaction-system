const router = require('express').Router();
const {authSystemUserMiddleware} = require('../middleware/auth.middleware');
const history = require('../controllers/history.controller');
router.get('/transactions',authSystemUserMiddleware,history.adminTransactions);
router.get('/audit-events',authSystemUserMiddleware,history.auditEvents);
module.exports = router;
