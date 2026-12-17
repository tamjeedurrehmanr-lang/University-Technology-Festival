import mongoose from 'mongoose';

const registrationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  registrationStatus: { type: String, enum: ['Registered', 'Cancelled'], required: true, default: 'Registered' },
  registeredAt: { type: Date, required: true },
  cancelledAt: { type: Date, default: null }
}, { timestamps: true });

registrationSchema.index({ user: 1, event: 1 }, { unique: true, name: 'unique_user_event_registration' });
registrationSchema.index({ user: 1, registeredAt: -1 });
registrationSchema.index({ event: 1 }, { name: 'registrations_by_event' });

export default mongoose.model('Registration', registrationSchema);
