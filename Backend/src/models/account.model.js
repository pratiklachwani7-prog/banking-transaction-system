const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'user', required: true, index: true },
  status: { type: String, enum: ['ACTIVE', 'FROZEN', 'CLOSED'], default: 'ACTIVE' },
  currency: { type: String, enum: ['INR'], required: true },
  // No financial defaults: never disguise a legacy document's format on read.
  formatVersion: { type: Number, enum: [2], required: true, immutable: true },
  kind: { type: String, enum: ['ordinary', 'system'], required: true, immutable: true },
  balancePaise: { type: Number, required: true, validate: Number.isSafeInteger },
  revision: { type: Number, min: 0, validate: Number.isSafeInteger },
  nickname: { type: String, maxlength: 80 },
}, { timestamps: true, strict: 'throw' });
schema.index({ user: 1, status: 1 });
schema.pre('validate', function () {
  if (this.kind === 'ordinary' && this.balancePaise < 0) this.invalidate('balancePaise', 'Ordinary balance must be nonnegative');
});
schema.methods.getBalance = function () {
  if (this.formatVersion !== 2 || !Number.isSafeInteger(this.balancePaise)) throw new Error('Incompatible legacy account');
  return this.balancePaise;
};
module.exports = mongoose.model('account', schema);
