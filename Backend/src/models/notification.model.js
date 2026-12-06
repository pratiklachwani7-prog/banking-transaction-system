const mongoose=require('mongoose');
const schema=new mongoose.Schema({
 eventId:{type:String,required:true,immutable:true},
 recipient:{type:mongoose.Schema.Types.ObjectId,ref:'user',required:true,immutable:true},
 transaction:{type:mongoose.Schema.Types.ObjectId,ref:'transaction',required:true,immutable:true},
 operation:{type:String,enum:['transfer','funding','reversal'],required:true,immutable:true},
 readAt:{type:Date,default:null},
},{timestamps:{createdAt:true,updatedAt:false},strict:'throw'});
schema.index({eventId:1,recipient:1},{unique:true});
schema.index({recipient:1,_id:-1});
module.exports=mongoose.model('notification',schema);
