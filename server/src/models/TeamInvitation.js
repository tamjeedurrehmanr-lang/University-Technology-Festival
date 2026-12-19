import mongoose from 'mongoose';
import { INVITATION_STATUSES } from '../utils/registrationRules.js';

const teamInvitationSchema = new mongoose.Schema({
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', required: true, immutable: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  inviter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  recipientEmail: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
    maxlength: 254,
    immutable: true,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  },
  status: { type: String, enum: INVITATION_STATUSES, required: true, default: 'Pending' },
  respondedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true, immutable: true },
  revokedAt: { type: Date, default: null }
}, { timestamps: true });

teamInvitationSchema.pre('validate', function validateInvitationDates() {
  if (['Accepted', 'Declined'].includes(this.status) && !this.respondedAt) {
    this.respondedAt = new Date();
  }
  if (this.status === 'Revoked' && !this.revokedAt) {
    this.revokedAt = new Date();
  }
});

teamInvitationSchema.index(
  { team: 1, recipientEmail: 1 },
  {
    unique: true,
    name: 'unique_outstanding_team_invitation',
    partialFilterExpression: { status: 'Pending' }
  }
);
teamInvitationSchema.index(
  { event: 1, recipient: 1 },
  {
    unique: true,
    name: 'unique_outstanding_competition_invitation_per_recipient',
    partialFilterExpression: { status: 'Pending', recipient: { $type: 'objectId' } }
  }
);
teamInvitationSchema.index({ event: 1, status: 1, expiresAt: 1 });
teamInvitationSchema.index({ recipient: 1, status: 1, createdAt: -1 });

export default mongoose.model('TeamInvitation', teamInvitationSchema);
