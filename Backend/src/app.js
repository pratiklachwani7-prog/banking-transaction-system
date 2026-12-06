//two work 1) To create instance of Service 2) To config the server ,,, in short creating a server

const express = require("express") ;
const cookieParser = require("cookie-parser") ;
const app = express() ;

app.disable('x-powered-by');
app.use((req,res,next)=>app.locals.telemetryMiddleware?app.locals.telemetryMiddleware(req,res,next):next());
app.use((req,res,next)=>{
    const instance=process.env.BANK_INSTANCE_ID;
    if(typeof instance==='string'&&/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(instance))res.set('X-Bank-Instance',instance);
    next();
});
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');next();});
app.use(express.json({ limit: '16kb' })) ;
app.use(cookieParser()) ;
app.get('/api/health',(req,res)=>{
    const ready=require('mongoose').connection.readyState===1&&!app.locals.shuttingDown;
    res.status(ready?200:503).json({status:ready?'ready':'not-ready',database:ready?'connected':'unavailable'});
});
app.use(['/api/auth/login','/api/auth/register'],(req,res,next)=>{
    if(req.method==='POST'&&app.locals.authRateLimit)return app.locals.authRateLimit(req,res,next);
    next();
});
 
/**
 * - Routes required 
 */
const authRouter = require("./routes/auth.route") ;
const accountRouter = require("./routes/account.routes");
const transactionRouter = require("./routes/transaction.routes");

/**
 * - useRoutes 
 */

app.use("/api/auth",authRouter)  ;
app.use("/api/accounts",accountRouter) ;
app.use("/api/transactions",transactionRouter) ;
app.use('/api/reconciliation', require('./routes/reconciliation.routes'));
app.use('/api', require('./routes/history.routes'));
app.use('/api/admin', require('./routes/admin.routes'));
app.use('/api/admin/accounts', require('./routes/account-admin.routes'));
app.use('/api/notifications',require('./routes/notification.routes'));
app.use('/api/admin/jobs',require('./routes/job-admin.routes'));

app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const knownCodes = new Set(['INVALID_REQUEST', 'INCOMPATIBLE_DATA', 'IDEMPOTENCY_CONFLICT', 'UNAUTHORIZED', 'FORBIDDEN',
        'SYSTEM_ACCOUNT_NOT_CONFIGURED', 'ACCOUNT_NOT_FOUND', 'ACCOUNT_UNAVAILABLE', 'FORBIDDEN_ACCOUNT_KIND',
        'BALANCE_LIMIT', 'INSUFFICIENT_FUNDS', 'RETRY_SAME_KEY', 'FINANCIAL_INDEXES_NOT_READY',
        'INVALID_CURSOR','TRANSACTION_NOT_FOUND','HISTORY_LIMIT_EXCEEDED',
        'PROTECTED_SYSTEM_ACCOUNT','STALE_REVISION','INVALID_TRANSITION','NONZERO_BALANCE','REVISION_LIMIT',
        'REVERSAL_NOT_ELIGIBLE','ALREADY_REVERSED','NOTIFICATION_NOT_FOUND','OUTBOX_NOT_FOUND','OUTBOX_FAILED']);
    if (knownCodes.has(error.code) && [400, 401, 403, 404, 409, 503].includes(error.status)) {
        return res.status(error.status).json({ code: error.code, message: error.code });
    }
    const status = error.type === 'entity.too.large' ? 413 :
        (error.type === 'entity.parse.failed' || error.name === 'ValidationError' || error.name === 'CastError') ? 400 : 500;
    return res.status(status).json({ message: status === 500 ? 'Internal server error' : 'Invalid request' });
});


module.exports = app
