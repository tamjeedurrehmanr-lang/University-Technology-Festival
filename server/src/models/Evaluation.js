import mongoose from 'mongoose';

const evaluationVersionSchema = new mongoose.Schema({
  version: { type: Number, required: true, min: 1 },
  design: { type: Number, required: true, min: 0, max: 100, integer: true },
  execution: { type: Number, required: true, min: 0, max: 100, integer: true },
  impact: { type: Number, required: true, min: 0, max: 100, integer: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  submittedAt: { type: Date, required: true }
}, { _id: false });

const evaluationSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true, immutable: true },
  judge: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  draft: {
    design: { type: Number, default: null, min: 0, max: 100, integer: true },
    execution: { type: Number, default: null, min: 0, max: 100, integer: true },
    impact: { type: Number, default: null, min: 0, max: 100, integer: true }
  },
  versions: { type: [evaluationVersionSchema], default: [] },
  locked: { type: Boolean, default: false }
}, { timestamps: true });

evaluationSchema.index({ event: 1, team: 1, judge: 1 }, { unique: true, name: 'unique_team_judge_evaluation' });
evaluationSchema.index({ event: 1, judge: 1 });

export default mongoose.model('Evaluation', evaluationSchema);
