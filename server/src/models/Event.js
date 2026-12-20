import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9]+$/ },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, required: true, trim: true, maxlength: 4000 },
  format: { type: String, enum: ['Workshop', 'Competition'], required: true },
  capacity: { type: Number, required: true, min: 1, max: 20 },
  registeredCount: { type: Number, default: 0, min: 0 },
  fee: { type: Number, required: true, min: 0, max: 4500 },
  eventDate: { type: String },
  eventStartTime: { type: String },
  eventEndTime: { type: String },
  venue: { type: String, trim: true, maxlength: 200 },
  venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue', default: null },
  sessionVersion: { type: Number, default: 0, min: 0 },
  scheduleAllocated: { type: Boolean, default: false },
  scheduleLockedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  cancellationReason: { type: String, trim: true, maxlength: 500, default: '' },
  imageUrl: { type: String, trim: true, maxlength: 2048 },
  opensAt: { type: Date, required: true },
  closesAt: { type: Date, required: true },
  organizer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['draft', 'published', 'cancelled'], default: 'draft' }
}, { timestamps: true });

eventSchema.index({ status: 1, closesAt: 1 });
eventSchema.index({ organizer: 1, createdAt: -1 }, { name: 'events_by_organizer_and_creation' });
eventSchema.index(
  { status: 1, format: 1, opensAt: 1, closesAt: 1 },
  { name: 'events_by_publication_format_and_window' }
);
export default mongoose.model('Event', eventSchema);
