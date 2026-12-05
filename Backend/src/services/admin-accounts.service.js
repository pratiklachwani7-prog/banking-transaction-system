const Account=require('../models/account.model');
const fail=(status,code)=>Object.assign(new Error(code),{status,code});
async function list({actor,query={}}){
 if(!actor?.systemUser)throw fail(403,'FORBIDDEN');
 if(!query||Object.keys(query).some(k=>!['status','limit','cursor'].includes(k))||Object.values(query).some(v=>typeof v!=='string'))throw fail(400,'INVALID_REQUEST');
 const limit=query.limit===undefined?25:/^\d{1,3}$/.test(query.limit)?Number(query.limit):NaN;
 if(!Number.isSafeInteger(limit)||limit<1||limit>100||(query.status&&!['ACTIVE','FROZEN','CLOSED'].includes(query.status))||(query.cursor&&!/^[a-f\d]{24}$/i.test(query.cursor)))throw fail(400,'INVALID_REQUEST');
 const rows=await Account.find({...(query.status?{status:query.status}:{}),...(query.cursor?{_id:{$lt:query.cursor}}:{})})
 .select('_id user status currency formatVersion kind balancePaise revision nickname createdAt').sort({_id:-1}).limit(limit+1).maxTimeMS(10000).lean();
 for(const a of rows)if(a.formatVersion!==2||a.currency!=='INR'||!Number.isSafeInteger(a.balancePaise)||!['ordinary','system'].includes(a.kind)||!['ACTIVE','FROZEN','CLOSED'].includes(a.status)||(a.kind==='ordinary'&&a.balancePaise<0)||(Object.hasOwn(a,'revision')&&(!Number.isSafeInteger(a.revision)||a.revision<0)))throw fail(409,'INCOMPATIBLE_DATA');
 return {accounts:rows.slice(0,limit).map(a=>({...a,revision:a.revision??0})),nextCursor:rows.length>limit?String(rows[limit-1]._id):null};
}
module.exports={list};
