const { Router } = require('express');
const { authSystemUserMiddleware } = require('../middleware/auth.middleware');
const controller = require('../controllers/account.controller');
const router = Router();
router.use(authSystemUserMiddleware);
router.get('/:accountId', controller.getAdminAccountController);
router.post('/:accountId/state', controller.setAccountStateController);
module.exports = router;
