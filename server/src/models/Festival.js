import mongoose from 'mongoose';

const festivalSchema = new mongoose.Schema({
  profileId: { type: String, default: 'UTF-2027' },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  startDate: { type: String, required: true },
  festivalClock: { type: Date, required: true },
  openingTime: { type: String, required: true, default: '09:00' },
  closingTime: { type: String, required: true, default: '21:00' },
  datesLocked: { type: Boolean, default: false }
}, { timestamps: true });

export default mongoose.model('Festival', festivalSchema);
