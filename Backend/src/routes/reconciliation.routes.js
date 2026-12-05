const { Router } = require('express');
const { authSystemUserMiddleware } = require('../middleware/auth.middleware');
const { getReconciliation } = require('../controllers/reconciliation.controller');

const router = Router();
router.get('/', authSystemUserMiddleware, getReconciliation);
module.exports = router;
