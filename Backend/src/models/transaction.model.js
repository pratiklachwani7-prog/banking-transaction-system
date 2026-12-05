const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  formatVersion: { type: Number, enum: [2], required: true, immutable: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true, immutable: true },
  operation: { type: String, enum: ['transfer', 'funding', 'reversal'], required: true, immutable: true },
  reversalOf: { type: mongoose.Schema.Types.ObjectId, ref: 'transaction', immutable: true, required: function () { return this.operation === 'reversal'; } },
  authorizationAudit: { type: mongoose.Schema.Types.ObjectId, ref: 'audit', immutable: true, required: function () { return this.operation === 'reversal'; } },
  fromAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'account', required: true, immutable: true, index: true },
  toAccount: { type: mongoose.Schema.Types.ObjectId, ref: 'account', required: true, immutable: true, index: true },
  amountPaise: { type: Number, required: true, min: 1, max: 1000000000000, validate: Number.isSafeInteger, immutable: true },
  currency: { type: String, enum: ['INR'], required: true, immutable: true },
  status: { type: String, enum: ['COMPLETED'], required: true, immutable: true },
  idempotencyKey: { type: String, required: true, maxlength: 128, immutable: true },
  fingerprint: { type: String, required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' });
schema.index({ actor: 1, operation: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { formatVersion: 2 } });
schema.index({ reversalOf: 1 }, { unique: true, partialFilterExpression: { formatVersion: 2, operation: 'reversal' } });
schema.index({ fromAccount:1, createdAt:-1, _id:-1 });
schema.index({ toAccount:1, createdAt:-1, _id:-1 });
schema.index({ createdAt:-1, _id:-1 });
function immutable() { throw new Error('Committed transactions are immutable'); }
for (const op of ['updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'bulkWrite']) schema.pre(op, immutable);
schema.pre('deleteOne', { document: true, query: false }, immutable);
schema.pre('save', function () { if (!this.isNew) immutable(); });
module.exports = mongoose.model('transaction', schema);
