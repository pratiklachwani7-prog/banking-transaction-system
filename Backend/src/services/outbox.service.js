const mongoose=require('mongoose');
const Account=require('../models/account.model');
const Outbox=require('../models/outbox.model');
const Notification=require('../models/notification.model');
const fail=(status,code)=>Object.assign(new Error(code),{status,code});
const validId=v=>typeof v==='string'&&/^[a-f\d]{24}$/i.test(v);
const validEvent=v=>typeof v==='string'&&/^financial-[a-f\d]{24}$/.test(v);
async function initializeOutbox(){await Promise.all([Outbox.init(),Notification.init()]);}
async function appendFinancialOutbox({transaction,session}){
 if(!session?.inTransaction())throw new Error('Outbox append requires an active caller transaction');
 if(!transaction?._id||!['transfer','funding','reversal'].includes(transaction.operation))throw new TypeError('Invalid financial outbox source');
 const accounts=await Account.find({_id:{$in:[transaction.fromAccount,transaction.toAccount]}}).select('_id user kind').session(session).lean();
 if(accounts.length!==2||accounts.some(a=>!mongoose.isObjectIdOrHexString(a.user)||!['ordinary','system'].includes(a.kind)))throw fail(409,'INCOMPATIBLE_DATA');
 const recipients=[...new Map(accounts.filter(a=>a.kind==='ordinary').map(a=>[String(a.user),a.user])).values()];
 if(!recipients.length)throw fail(409,'INCOMPATIBLE_DATA');
 const [event]=await Outbox.create([{eventId:`financial-${transaction._id}`,transaction:transaction._id,operation:transaction.operation,recipients}],{session});
 return event.toObject();
}
function timing(now,leaseMs){if(!(now instanceof Date)||!Number.isFinite(now.getTime())||!Number.isSafeInteger(leaseMs)||leaseMs<1||leaseMs>3600000)throw new TypeError('Invalid lease timing');}
async function leaseEvent({owner,now=new Date(),leaseMs=30000,maxAttempts=8}){
 timing(now,leaseMs);if(typeof owner!=='string'||!owner||owner.length>100||!Number.isSafeInteger(maxAttempts)||maxAttempts<1||maxAttempts>100)throw new TypeError('Invalid relay owner/attempt limit');
 await Outbox.updateMany({status:{$in:['pending','dispatched']},availableAt:{$lte:now},dispatchAttempts:{$gte:maxAttempts},$or:[{leaseUntil:{$lte:now}},{leaseUntil:{$exists:false}}]},{$set:{status:'failed',lastErrorCode:'DISPATCH_ATTEMPTS_EXHAUSTED'},$unset:{leaseOwner:1,leaseUntil:1}});
 return Outbox.findOneAndUpdate({status:{$in:['pending','dispatched']},availableAt:{$lte:now},dispatchAttempts:{$lt:maxAttempts},$or:[{leaseUntil:{$lte:now}},{leaseUntil:{$exists:false}}]},{$set:{leaseOwner:owner,leaseUntil:new Date(now.getTime()+leaseMs)},$inc:{dispatchAttempts:1}},{returnDocument:'after',sort:{availableAt:1,_id:1}}).lean();
}
async function markDispatched({eventId,owner,now=new Date(),recoveryMs=30000}){
 timing(now,recoveryMs);
 const updated=await Outbox.updateOne({eventId,leaseOwner:owner,status:{$in:['pending','dispatched']}},{$set:{status:'dispatched',dispatchedAt:now,availableAt:new Date(now.getTime()+recoveryMs)},$unset:{leaseOwner:1,leaseUntil:1,lastErrorCode:1}});
 return updated.modifiedCount===1;
}
async function recordDispatchFailure({eventId,owner,now=new Date(),maxAttempts=8,baseBackoffMs=1000,errorCode='QUEUE_UNAVAILABLE'}){
 if(!Number.isSafeInteger(maxAttempts)||maxAttempts<1||!Number.isSafeInteger(baseBackoffMs)||baseBackoffMs<1)throw new TypeError('Invalid retry policy');
 const row=await Outbox.findOne({eventId,leaseOwner:owner,status:{$in:['pending','dispatched']}}).lean();if(!row)return false;
 const terminal=row.dispatchAttempts>=maxAttempts;
 const delay=Math.min(60000,baseBackoffMs*2**Math.min(row.dispatchAttempts-1,16));
 const updated=await Outbox.updateOne({_id:row._id,leaseOwner:owner,status:{$in:['pending','dispatched']}},{$set:{status:terminal?'failed':'pending',availableAt:new Date(now.getTime()+delay),lastErrorCode:/^[A-Z_]{1,80}$/.test(errorCode)?errorCode:'QUEUE_UNAVAILABLE'},$unset:{leaseOwner:1,leaseUntil:1}});
 return updated.modifiedCount===1;
}
async function deliverEvent(eventId,{checkpoint=async()=>{}}={}){
 if(!validEvent(eventId))throw fail(400,'INVALID_REQUEST');
 const session=await mongoose.startSession();
 try{return await session.withTransaction(async()=>{
  const event=await Outbox.findOne({eventId}).session(session).lean();
  if(!event)throw fail(404,'OUTBOX_NOT_FOUND');
  if(event.status==='completed')return{replayed:true,notificationCount:event.recipients.length};
  if(event.status==='failed')throw fail(409,'OUTBOX_FAILED');
  for(const recipient of event.recipients)await Notification.updateOne({eventId,recipient},{$setOnInsert:{eventId,recipient,transaction:event.transaction,operation:event.operation}},{upsert:true,session});
  await checkpoint('notifications-created');
  await Outbox.updateOne({_id:event._id,status:{$ne:'completed'}},{$set:{status:'completed',completedAt:new Date()},$inc:{processingAttempts:1},$unset:{leaseOwner:1,leaseUntil:1,lastErrorCode:1}},{session});
  await checkpoint('completed');
  return{replayed:false,notificationCount:event.recipients.length};
 },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},timeoutMS:30000,maxCommitTimeMS:10000});}
 catch(error){if(error.code===11000){const done=await Outbox.findOne({eventId,status:'completed'}).lean();if(done)return{replayed:true,notificationCount:done.recipients.length};}throw error;}
 finally{await session.endSession();}
}
async function recordProcessingFailure(eventId,{terminal,errorCode='NOTIFICATION_FAILED'}={}){
 if(!validEvent(eventId))return false;
 if(!/^[A-Z_]{1,80}$/.test(errorCode))errorCode='NOTIFICATION_FAILED';
 const updated=await Outbox.updateOne({eventId,status:{$nin:['completed','failed']}},{$set:{lastErrorCode:errorCode,...(terminal?{status:'failed'}:{})},$inc:{processingAttempts:1},...(terminal?{$unset:{leaseOwner:1,leaseUntil:1}}:{})});
 return updated.modifiedCount===1;
}
function page(query={}){
 if(Object.keys(query).some(k=>!['limit','cursor','status'].includes(k))||Object.values(query).some(v=>typeof v!=='string'))throw fail(400,'INVALID_REQUEST');
 const limit=query.limit===undefined?25:/^\d+$/.test(query.limit)?Number(query.limit):NaN;
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||(query.cursor&&!validId(query.cursor))||(query.status&&!['pending','dispatched','completed','failed'].includes(query.status)))throw fail(400,'INVALID_REQUEST');
 return{limit,cursor:query.cursor,status:query.status};
}
async function listNotifications({actor,query={}}){
 if(!actor?._id)throw fail(401,'UNAUTHORIZED');const p=page(query);if(p.status)throw fail(400,'INVALID_REQUEST');
 const rows=await Notification.find({recipient:actor._id,...(p.cursor?{_id:{$lt:new mongoose.Types.ObjectId(p.cursor)}}:{})}).select('_id eventId recipient transaction operation readAt createdAt').sort({_id:-1}).limit(p.limit+1).maxTimeMS(10000).lean();
 return{notifications:rows.slice(0,p.limit),nextCursor:rows.length>p.limit?String(rows[p.limit-1]._id):null};
}
async function markRead({actor,notificationId}){
 if(!actor?._id)throw fail(401,'UNAUTHORIZED');if(!validId(notificationId))throw fail(400,'INVALID_REQUEST');
 const current=await Notification.findOne({_id:notificationId,recipient:actor._id}).lean();if(!current)throw fail(404,'NOTIFICATION_NOT_FOUND');
 if(!current.readAt)await Notification.updateOne({_id:current._id,recipient:actor._id,readAt:null},{$set:{readAt:new Date()}});
 return{notificationId:String(current._id),read:true};
}
async function listJobs({actor,query={}}){
 if(!actor?.systemUser)throw fail(403,'FORBIDDEN');const p=page(query);
 const rows=await Outbox.find({...(p.status?{status:p.status}:{}),...(p.cursor?{_id:{$lt:new mongoose.Types.ObjectId(p.cursor)}}:{})}).select('_id eventId transaction operation status dispatchAttempts processingAttempts availableAt lastErrorCode createdAt completedAt').sort({_id:-1}).limit(p.limit+1).maxTimeMS(10000).lean();
 return{jobs:rows.slice(0,p.limit),nextCursor:rows.length>p.limit?String(rows[p.limit-1]._id):null};
}
// Operational sampling is read-only and approximate, never a ledger certificate.
async function collectOperationalState({queue,now=new Date(),maxTimeMS=1000}={}){
 if(!(now instanceof Date)||!Number.isFinite(now.getTime())||!Number.isSafeInteger(maxTimeMS)||maxTimeMS<1||maxTimeMS>2000)throw new TypeError('Invalid bounded operational collection');
 const result={outbox:null,oldestPendingAgeSeconds:null,queue:null};
 if(mongoose.connection.readyState===1){
  try{
   const statuses=['pending','dispatched','completed','failed'];
   const counts=await Promise.all(statuses.map(status=>Outbox.countDocuments({status}).maxTimeMS(maxTimeMS)));
   const oldest=await Outbox.findOne({status:{$in:['pending','dispatched']}}).select('createdAt').sort({createdAt:1}).maxTimeMS(maxTimeMS).lean();
   if(counts.every(n=>Number.isSafeInteger(n)&&n>=0)&&(!oldest||oldest.createdAt instanceof Date&&Number.isFinite(oldest.createdAt.getTime()))){result.outbox=Object.fromEntries(statuses.map((status,i)=>[status,counts[i]]));result.oldestPendingAgeSeconds=oldest?Math.max(0,(now.getTime()-oldest.createdAt.getTime())/1000):0;}
  }catch{/* Missing samples remain unknown; do not overwrite previous metrics with zero. */}
 }
 if(typeof queue?.getJobCounts==='function'){
  let timer;
  try{
   const states=['waiting','active','delayed','failed','completed','paused'];
   const counts=await Promise.race([queue.getJobCounts(...states),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Queue collection deadline')),maxTimeMS);})]);
   if(states.every(state=>Number.isSafeInteger(counts?.[state])&&counts[state]>=0))result.queue=Object.fromEntries(states.map(state=>[state,counts[state]]));
  }catch{/* A disconnected queue is not an empty queue. */}finally{clearTimeout(timer);}
 }
 return result;
}
module.exports={initializeOutbox,appendFinancialOutbox,leaseEvent,markDispatched,recordDispatchFailure,deliverEvent,recordProcessingFailure,listNotifications,markRead,listJobs,collectOperationalState};
