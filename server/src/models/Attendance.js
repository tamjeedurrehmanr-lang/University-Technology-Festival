import mongoose from 'mongoose';

const memberDecisionSchema = new mongoose.Schema({
  participant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', required: true },
  decision: { type: String, enum: ['Present', 'Absent', null], default: null }
}, { _id: false });

const attendanceSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, unique: true, immutable: true },
  openedAt: { type: Date, required: true, immutable: true },
  openedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  venueSnapshot: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue', default: null, immutable: true },
  sessionSnapshot: {
    festivalDay: { type: String, default: null },
    startTime: { type: String, default: null },
    endTime: { type: String, default: null }
  },
  rosterSnapshot: { type: [memberDecisionSchema], default: [] },
  status: { type: String, enum: ['Open', 'Final'], default: 'Open' },
  finalizedAt: { type: Date, default: null },
  finalizedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

attendanceSchema.index({ status: 1, event: 1 });

export default mongoose.model('Attendance', attendanceSchema);
