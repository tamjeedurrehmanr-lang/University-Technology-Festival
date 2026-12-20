import mongoose from 'mongoose';

const appealSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true, immutable: true },
  captain: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  criterion: { type: String, enum: ['Design', 'Execution', 'Impact'], required: true, immutable: true },
  grounds: { type: String, required: true, trim: true, maxlength: 2000 },
  submittedAt: { type: Date, required: true, immutable: true },
  decision: { type: String, enum: ['Accepted', 'Rejected', null], default: null },
  reasons: { type: String, trim: true, maxlength: 2000, default: '' },
  decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  decidedAt: { type: Date, default: null },
  certifiedScore: { type: Number, min: 0, max: 100, integer: true, default: null },
  supersededPublication: { type: mongoose.Schema.Types.ObjectId, ref: 'ResultPublication', default: null }
}, { timestamps: true });

appealSchema.index({ event: 1, team: 1, criterion: 1 }, { unique: true, name: 'one_appeal_per_team_criterion' });
appealSchema.index({ event: 1, decision: 1, submittedAt: 1 });

export default mongoose.model('Appeal', appealSchema);
