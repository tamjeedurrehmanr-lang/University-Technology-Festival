import mongoose from 'mongoose';

const venueSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, maxlength: 24 },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  capacity: { type: Number, required: true, integer: true, min: 1, max: 1000 },
  status: { type: String, enum: ['Active', 'Disabled'], default: 'Active' }
}, { timestamps: true });

venueSchema.index({ status: 1, code: 1 });

export default mongoose.model('Venue', venueSchema);
