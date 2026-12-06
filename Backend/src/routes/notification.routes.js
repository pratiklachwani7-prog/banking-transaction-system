const router=require('express').Router();
const {authMiddleware}=require('../middleware/auth.middleware');
const outbox=require('../services/outbox.service');
router.use(authMiddleware);
router.get('/',async(req,res)=>res.set('Cache-Control','no-store').json(await outbox.listNotifications({actor:req.user,query:req.query})));
router.post('/:notificationId/read',async(req,res)=>{if(req.body&&Object.keys(req.body).length)throw Object.assign(new Error('INVALID_REQUEST'),{status:400,code:'INVALID_REQUEST'});return res.set('Cache-Control','no-store').json(await outbox.markRead({actor:req.user,notificationId:req.params.notificationId}));});
module.exports=router;
