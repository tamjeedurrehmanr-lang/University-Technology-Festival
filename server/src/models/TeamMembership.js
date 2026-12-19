import mongoose from 'mongoose';
import { MEMBERSHIP_STATUSES } from '../utils/registrationRules.js';

const teamMembershipSchema = new mongoose.Schema({
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true, immutable: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  participant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  membershipStatus: {
    type: String,
    enum: MEMBERSHIP_STATUSES,
    required: true,
    default: 'Active'
  },
  joinedAt: { type: Date, required: true, default: Date.now, immutable: true },
  leftAt: { type: Date, default: null }
}, { timestamps: true });

teamMembershipSchema.pre('validate', function validateMembershipDates() {
  if (this.membershipStatus === 'Active') {
    this.leftAt = null;
  } else if (!this.leftAt) {
    this.leftAt = new Date();
  }
});

teamMembershipSchema.index(
  { event: 1, participant: 1 },
  {
    unique: true,
    name: 'unique_active_participant_per_competition',
    partialFilterExpression: { membershipStatus: 'Active' }
  }
);
teamMembershipSchema.index(
  { team: 1, participant: 1 },
  {
    unique: true,
    name: 'unique_active_team_membership',
    partialFilterExpression: { membershipStatus: 'Active' }
  }
);
teamMembershipSchema.index({ team: 1, membershipStatus: 1, joinedAt: 1 });

export default mongoose.model('TeamMembership', teamMembershipSchema);
