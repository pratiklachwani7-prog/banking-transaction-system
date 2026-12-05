const router=require('express').Router();
const {authSystemUserMiddleware}=require('../middleware/auth.middleware');
const outbox=require('../services/outbox.service');
router.use(authSystemUserMiddleware);
router.get('/',async(req,res)=>res.set('Cache-Control','no-store').json(await outbox.listJobs({actor:req.user,query:req.query})));
module.exports=router;
