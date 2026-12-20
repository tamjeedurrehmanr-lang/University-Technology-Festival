import mongoose from 'mongoose';

const paymentSubmissionSchema = new mongoose.Schema({
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', required: true, immutable: true },
  invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, immutable: true },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  paymentReference: { type: String, required: true, trim: true, lowercase: true, maxlength: 120, immutable: true },
  submittedAmount: { type: Number, required: true, min: 1 },
  submittedAt: { type: Date, default: Date.now, immutable: true },
  status: { type: String, enum: ['Pending', 'Verified', 'Rejected'], default: 'Pending' },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decidedAt: { type: Date, default: null },
  rejectionReason: { type: String, trim: true, maxlength: 500, default: '' },
  verifiedAmount: { type: Number, default: 0, min: 0 },
  idempotencyKey: { type: String, trim: true, maxlength: 180, default: null }
}, { timestamps: true });

paymentSubmissionSchema.index(
  { paymentReference: 1 },
  { unique: true, name: 'unique_payment_reference' }
);
paymentSubmissionSchema.index({ entry: 1, status: 1 });
paymentSubmissionSchema.index(
  { idempotencyKey: 1 },
  { unique: true, sparse: true, name: 'unique_payment_idempotency_key' }
);

export default mongoose.model('PaymentSubmission', paymentSubmissionSchema);
