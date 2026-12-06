const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  eventKey: { type: String, required: true, immutable: true, unique: true, maxlength: 256 },
  eventType: { type: String, required: true, immutable: true, enum: ['ACCOUNT_CREATED','ACCOUNT_SETTINGS_CHANGED','ACCOUNT_STATE_CHANGED','TRANSACTION_COMMITTED','TRANSACTION_REVERSED'] },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true, immutable: true },
  actorRole: { type: String, enum: ['user','system'], required: true, immutable: true },
  subjectType: { type: String, enum: ['account','transaction'], required: true, immutable: true },
  subjectId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
  transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'transaction', immutable: true, index: true },
  reason: { type: String, maxlength: 500, immutable: true },
  fingerprint: { type: String, immutable: true },
  result: { type: mongoose.Schema.Types.Mixed, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' });
schema.index({createdAt:-1,_id:-1});
schema.index({subjectId:1,createdAt:-1,_id:-1});
function immutable() { throw new Error('Audit events are immutable'); }
for (const op of ['updateOne','updateMany','replaceOne','deleteOne','deleteMany','findOneAndUpdate','findOneAndDelete','findOneAndReplace','bulkWrite']) schema.pre(op,immutable);
schema.pre('deleteOne',{document:true,query:false},immutable);
schema.pre('save',function(){if(!this.isNew)immutable();});
module.exports=mongoose.model('audit',schema);
