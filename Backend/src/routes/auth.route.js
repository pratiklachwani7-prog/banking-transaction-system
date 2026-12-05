const express = require("express") ;
const authController = require("../controllers/auth.controller") ;
const router = express.Router() ;
const {authMiddleware}=require('../middleware/auth.middleware');
router.get('/me',authMiddleware,authController.currentSessionController);

//Post /api/auth/register
router.post("/register",authController.userRegisterController) ;

//POST /api/auth/login
router.post("/login",authController.userLoginController) ;

//POST /api/auth/logout

router.post("/logout",authController.userLogOutController)
module.exports = router ;
