import mongoose from 'mongoose';

const organizerLockSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId },
  token: { type: String, default: null },
  lockedUntil: { type: Date, default: null }
}, { versionKey: false });

export default mongoose.model('OrganizerLock', organizerLockSchema);
