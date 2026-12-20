import mongoose from 'mongoose';

const auditLogSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', default: null },
  actionType: { type: String, required: true, trim: true, maxlength: 80 },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  actorLabel: { type: String, enum: ['System', 'Admin', 'Organizer', 'Participant', 'Judge'], default: 'System', immutable: true },
  festivalTimestamp: { type: Date, required: true, immutable: true },
  before: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  after: { type: mongoose.Schema.Types.Mixed, default: null, immutable: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', default: null },
  idempotencyKey: { type: String, trim: true, maxlength: 180, default: null }
}, { timestamps: true });

auditLogSchema.index({ event: 1, festivalTimestamp: -1 });
auditLogSchema.index({ actionType: 1, festivalTimestamp: -1 });
auditLogSchema.index({ idempotencyKey: 1 }, { sparse: true, unique: true });

export default mongoose.model('AuditLog', auditLogSchema);
