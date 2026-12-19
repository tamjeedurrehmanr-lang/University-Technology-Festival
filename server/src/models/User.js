import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  password: { type: String, required: true, select: false },
  university: { type: String, default: '', trim: true, maxlength: 120 },
  division: { type: String, enum: ['A', 'B', 'C', null], default: null },
  role: { type: String, enum: ['Participant', 'Organizer', 'Judge', 'Admin'], required: true },
  status: { type: String, enum: ['Active', 'Suspended', 'Disabled'], required: true, default: 'Active' }
}, { timestamps: true });

userSchema.index({ role: 1, status: 1 }, { name: 'users_by_role_and_status' });

export default mongoose.model('User', userSchema);
