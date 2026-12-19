import mongoose from 'mongoose';
import { TEAM_STATUSES } from '../utils/registrationRules.js';

const teamSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  code: {
    type: String,
    required: true,
    unique: true,
    uppercase: true,
    trim: true,
    match: /^[A-Z0-9]+$/,
    maxlength: 24
  },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
  captain: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: TEAM_STATUSES, required: true, default: 'Recruiting' }
}, { timestamps: true });

teamSchema.index({ event: 1, status: 1 }, { name: 'teams_by_event_and_status' });

export default mongoose.model('Team', teamSchema);
