const {randomUUID}=require('node:crypto');

// All strings entering a record come from these finite sets or strict correlation formats.
// Never serialize a request, Error, arbitrary fields object, message or configuration value.
const roles=new Set(['api','relay','worker','observer']);
const levels=new Set(['debug','info','warn','error']);
const events=new Set([
 'api_ready','api_startup_failed','api_stopped','api_shutdown_failed',
 'relay_ready','relay_startup_failed','relay_stopped','relay_shutdown_failed',
 'worker_ready','worker_startup_failed','worker_stopped','worker_shutdown_failed',
 'http_request_completed','http_request_aborted','financial_command_completed',
 'reconciliation_completed','reconciliation_failed','metrics_started','metrics_stopped',
 'metrics_startup_failed','collector_failed','collector_recovered',
 'worker_error','queue_error','receipt_status_failed','job_failed_terminal','job_retry',
 'notification_completed','outbox_publish_retry','outbox_relay_error',
]);
const codes=new Set([
 'INVALID_REQUEST','INCOMPATIBLE_DATA','IDEMPOTENCY_CONFLICT','UNAUTHORIZED','FORBIDDEN',
 'SYSTEM_ACCOUNT_NOT_CONFIGURED','ACCOUNT_NOT_FOUND','ACCOUNT_UNAVAILABLE','FORBIDDEN_ACCOUNT_KIND',
 'BALANCE_LIMIT','INSUFFICIENT_FUNDS','RETRY_SAME_KEY','FINANCIAL_INDEXES_NOT_READY',
 'INVALID_CURSOR','TRANSACTION_NOT_FOUND','HISTORY_LIMIT_EXCEEDED',
 'PROTECTED_SYSTEM_ACCOUNT','STALE_REVISION','INVALID_TRANSITION','NONZERO_BALANCE','REVISION_LIMIT',
 'REVERSAL_NOT_ELIGIBLE','ALREADY_REVERSED','NOTIFICATION_NOT_FOUND','OUTBOX_NOT_FOUND','OUTBOX_FAILED',
 'RECONCILIATION_LIMIT_EXCEEDED','AUTH_RATE_LIMITED','AUTH_RATE_LIMIT_UNAVAILABLE',
 'QUEUE_UNAVAILABLE','DATABASE_UNAVAILABLE','CONFIGURATION_OR_SERVICE_UNAVAILABLE',
 'SHUTDOWN_DEADLINE','CONFIGURATION_INVALID','METRICS_UNAVAILABLE','COLLECTION_FAILED','INTERNAL_ERROR',
]);
const categories=new Set(['validation','authorization','business','conflict','dependency','timeout','internal','lifecycle','configuration']);
const outcomes=new Set(['new_ack','replayed_ack','rejected','conflict','retry','error','healthy','unhealthy','unknown','completed','terminal','started','stopped']);
const operations=new Set(['transfer','funding','reversal']);
const dependencies=new Set(['mongo','redis','http','queue','metrics']);
const methods=new Set(['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS']);
const routes=new Set([
 '/api/health','/api/auth/me','/api/auth/register','/api/auth/login','/api/auth/logout',
 '/api/accounts','/api/accounts/balance/:accountId','/api/accounts/:accountId',
 '/api/accounts/:accountId/settings','/api/accounts/:accountId/close',
 '/api/accounts/:accountId/transactions','/api/accounts/:accountId/transactions/summary',
 '/api/accounts/:accountId/transactions/statement','/api/transactions',
 '/api/transactions/system/initial-funds','/api/transactions/:transactionId',
 '/api/transactions/:transactionId/reversals','/api/reconciliation',
 '/api/admin/transactions','/api/admin/audit-events','/api/admin/accounts',
 '/api/admin/accounts/:accountId','/api/admin/accounts/:accountId/state','/api/admin/jobs',
 '/api/notifications','/api/notifications/:notificationId/read',
]);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const objectId=/^[a-f0-9]{24}$/i;
const eventId=/^financial-[a-f0-9]{24}$/i;

function safeRequestId(value){
 return typeof value==='string'&&uuid.test(value)?value.toLowerCase():randomUUID();
}
// Accept an Express route template assembled by trusted middleware, never a raw URL.
function normalizeRoute(value){
 if(typeof value!=='string'||value.length>160)return'unknown';
 const normalized=value.endsWith('/')?value.slice(0,-1):value;
 return routes.has(normalized)?normalized:'unknown';
}
function createLogger({role='api',sink=line=>process.stdout.write(line)}={}){
 const safeRole=roles.has(role)?role:'unknown';
 function log(level,event,fields={}){
  try{
   if(!levels.has(level)||!events.has(event)||typeof sink!=='function')return false;
   const row={timestamp:new Date().toISOString(),level,role:safeRole,event};
   if(fields&&typeof fields==='object'){
    const requestId=fields.requestId;if(requestId!==undefined)row.requestId=safeRequestId(requestId);
    const transactionId=fields.transactionId;if(typeof transactionId==='string'&&objectId.test(transactionId))row.transactionId=transactionId.toLowerCase();
    const correlation=fields.eventId;if(typeof correlation==='string'&&eventId.test(correlation))row.eventId=correlation.toLowerCase();
    const route=fields.route;if(route!==undefined)row.route=normalizeRoute(route);
    const method=fields.method;if(method!==undefined)row.method=methods.has(method)?method:'OTHER';
    for(const[key,allowed]of [['code',codes],['category',categories],['outcome',outcomes],['operation',operations],['dependency',dependencies]]){
     const value=fields[key];if(allowed.has(value))row[key]=value;
    }
    const status=fields.status;if(Number.isInteger(status)&&status>=100&&status<=599)row.status=status;
    const duration=fields.durationMs;if(typeof duration==='number'&&Number.isFinite(duration)&&duration>=0&&duration<=300000)row.durationMs=duration;
    const attempt=fields.attempt;if(Number.isSafeInteger(attempt)&&attempt>=1&&attempt<=100)row.attempt=attempt;
    const issues=fields.issueCount;if(Number.isSafeInteger(issues)&&issues>=0&&issues<=50000)row.issueCount=issues;
   }
   const result=sink(`${JSON.stringify(row)}\n`);
   if(result&&typeof result.then==='function')Promise.resolve(result).catch(()=>{});
   return true;
  }catch{return false;} // An observer must not change a committed financial outcome.
 }
 return Object.freeze({log});
}
module.exports={createLogger,safeRequestId,normalizeRoute};
