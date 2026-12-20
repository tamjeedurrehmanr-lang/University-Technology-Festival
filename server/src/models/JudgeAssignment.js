import mongoose from 'mongoose';

const judgeAssignmentSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  judge: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  assignedAt: { type: Date, default: Date.now, immutable: true },
  fixedAt: { type: Date, default: null }
}, { timestamps: true });

judgeAssignmentSchema.index({ event: 1, judge: 1 }, { unique: true, name: 'unique_judge_event_assignment' });
judgeAssignmentSchema.index({ judge: 1, event: 1 });

export default mongoose.model('JudgeAssignment', judgeAssignmentSchema);
