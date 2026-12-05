const {Queue,Worker}=require('bullmq');
const outbox=require('../services/outbox.service');
const QUEUE_NAME='financial-notifications';
function options(prefix){if(typeof prefix!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(prefix))throw new TypeError('Invalid queue prefix');return{prefix};}
function createQueue({connection,prefix='bank',log=()=>{}}={}){
 const queue=new Queue(QUEUE_NAME,{connection,...options(prefix),defaultJobOptions:{attempts:5,backoff:{type:'exponential',delay:500,jitter:0.25},removeOnComplete:{age:86400,count:10000},removeOnFail:{age:604800,count:10000}}});
 queue.on('error',()=>log({level:'error',event:'queue_error',code:'QUEUE_UNAVAILABLE'}));
 return queue;
}
function createWorker({connection,prefix='bank',concurrency=4,processor=outbox.deliverEvent,log=()=>{},lockDuration=30000,stalledInterval=30000,maxStalledCount=2}={}){
 if(!Number.isSafeInteger(concurrency)||concurrency<1||concurrency>32)throw new TypeError('Invalid worker concurrency');
 if(!Number.isSafeInteger(lockDuration)||lockDuration<100||lockDuration>3600000||!Number.isSafeInteger(stalledInterval)||stalledInterval<100||stalledInterval>3600000||!Number.isSafeInteger(maxStalledCount)||maxStalledCount<1||maxStalledCount>10)throw new TypeError('Invalid worker recovery bounds');
 const worker=new Worker(QUEUE_NAME,async job=>{
  if(!job.data||Object.keys(job.data).some(k=>k!=='eventId')||!/^financial-[a-f\d]{24}$/.test(job.data.eventId))throw new Error('INVALID_JOB');
  return processor(job.data.eventId);
 },{connection,...options(prefix),concurrency,lockDuration,stalledInterval,maxStalledCount});
 worker.on('error',()=>log({level:'error',event:'worker_error',code:'QUEUE_UNAVAILABLE'}));
 worker.on('failed',(job)=>{if(!job)return;const terminal=job.attemptsMade>=(job.opts.attempts||1);void outbox.recordProcessingFailure(job.data?.eventId,{terminal}).catch(()=>log({level:'error',event:'receipt_status_failed',code:'DATABASE_UNAVAILABLE'}));log({level:'warn',event:terminal?'job_failed_terminal':'job_retry',eventId:job.data?.eventId,attempt:job.attemptsMade});});
 worker.on('completed',job=>log({level:'info',event:'notification_completed',eventId:job.data?.eventId}));
 return worker;
}
module.exports={QUEUE_NAME,createQueue,createWorker};
