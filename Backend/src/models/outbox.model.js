const mongoose=require('mongoose');
const schema=new mongoose.Schema({
 eventId:{type:String,required:true,unique:true,immutable:true,match:/^financial-[a-f\d]{24}$/},
 transaction:{type:mongoose.Schema.Types.ObjectId,ref:'transaction',required:true,unique:true,immutable:true},
 operation:{type:String,enum:['transfer','funding','reversal'],required:true,immutable:true},
 recipients:{type:[mongoose.Schema.Types.ObjectId],required:true,immutable:true,validate:v=>v.length>0&&v.length<=2},
 status:{type:String,enum:['pending','dispatched','completed','failed'],default:'pending',required:true},
 availableAt:{type:Date,default:Date.now,required:true},
 leaseOwner:{type:String,maxlength:100},leaseUntil:{type:Date},
 dispatchAttempts:{type:Number,default:0,min:0,validate:Number.isSafeInteger},
 processingAttempts:{type:Number,default:0,min:0,validate:Number.isSafeInteger},
 lastErrorCode:{type:String,maxlength:80},dispatchedAt:Date,completedAt:Date,
},{timestamps:true,strict:'throw'});
schema.index({status:1,availableAt:1,leaseUntil:1,_id:1});
schema.index({createdAt:-1,_id:-1});
module.exports=mongoose.model('outbox',schema);
