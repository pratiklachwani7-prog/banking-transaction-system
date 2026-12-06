const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  formatVersion: { type: Number, enum: [2], required: true, immutable: true },
  account: { type: mongoose.Schema.Types.ObjectId, ref: 'account', required: true, immutable: true, index: true },
  transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'transaction', required: true, immutable: true },
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  currency: { type: String, enum: ['INR'], required: true, immutable: true },
  type: { type: String, enum: ['DEBIT', 'CREDIT'], required: true, immutable: true },
}, { timestamps: { createdAt: true, updatedAt: false }, strict: 'throw' });
schema.index({ transaction: 1, type: 1 }, { unique: true, partialFilterExpression: { formatVersion: 2 } });
schema.index({ account:1, createdAt:1, _id:1 });
function immutable() { throw new Error('Ledger entries are immutable'); }
for (const op of ['updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace', 'bulkWrite']) schema.pre(op, immutable);
schema.pre('deleteOne', { document: true, query: false }, immutable);
schema.pre('save', function () { if (!this.isNew) immutable(); });
module.exports = mongoose.model('ledger', schema);
