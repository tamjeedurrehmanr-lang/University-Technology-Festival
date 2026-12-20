import mongoose from 'mongoose';

const refundInstallmentSchema = new mongoose.Schema({
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, immutable: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', required: true, immutable: true },
  transactionId: { type: String, required: true, trim: true, maxlength: 120, immutable: true },
  amount: { type: Number, required: true, min: 1 },
  refundedAt: { type: Date, default: Date.now, immutable: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true }
}, { timestamps: true });

refundInstallmentSchema.index({ transactionId: 1 }, { unique: true, name: 'unique_refund_transaction_id' });
refundInstallmentSchema.index({ invoice: 1, refundedAt: 1 });

export default mongoose.model('RefundInstallment', refundInstallmentSchema);
