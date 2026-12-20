import mongoose from 'mongoose';

const rankedTeamSchema = new mongoose.Schema({
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true },
  entry: { type: mongoose.Schema.Types.ObjectId, ref: 'Registration', required: true },
  rank: { type: Number, required: true, min: 1, integer: true },
  designAverage: { type: Number, required: true },
  executionAverage: { type: Number, required: true },
  impactAverage: { type: Number, required: true },
  totalScore: { type: Number, required: true }
}, { _id: false });

const resultPublicationSchema = new mongoose.Schema({
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  version: { type: Number, required: true, min: 1, immutable: true },
  publishedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  publishedAt: { type: Date, required: true, immutable: true },
  rankings: { type: [rankedTeamSchema], default: [] }
}, { timestamps: true });

resultPublicationSchema.index({ event: 1, version: 1 }, { unique: true, name: 'unique_event_result_version' });

export default mongoose.model('ResultPublication', resultPublicationSchema);
