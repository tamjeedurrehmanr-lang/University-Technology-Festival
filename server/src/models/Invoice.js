import mongoose from 'mongoose';

const invoiceSchema = new mongoose.Schema({
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', required: true, unique: true, immutable: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  originalFee: { type: Number, required: true, min: 0 },
  discountPercent: { type: Number, enum: [0, 20], required: true },
  discountAmount: { type: Number, required: true, min: 0 },
  finalCharge: { type: Number, required: true, min: 0 },
  verifiedPaymentAmount: { type: Number, default: 0, min: 0 },
  outstandingBalance: { type: Number, default: 0, min: 0 },
  refundEntitlement: { type: Number, default: 0, min: 0 },
  refundPaid: { type: Number, default: 0, min: 0 },
  refundStillDue: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['Pending', 'Settled', 'Refunded', 'Cancelled'], default: 'Pending' }
}, { timestamps: true });

invoiceSchema.index({ event: 1, status: 1 });

export default mongoose.model('Invoice', invoiceSchema);
