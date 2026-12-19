import mongoose from 'mongoose';
import { ACTIVE_ENTRY_STATUSES, ENTRY_STATUSES, ENTRY_TYPES, TEAM_MAX_MEMBERS, TEAM_MIN_MEMBERS } from '../utils/registrationRules.js';

const rosterSnapshotSchema = new mongoose.Schema({
  participant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  university: { type: String, default: '', trim: true, maxlength: 120 },
  division: { type: String, enum: ['A', 'B', 'C'], required: true }
}, { _id: false });

const registrationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true, immutable: true },
  registrationStatus: { type: String, enum: ['Registered', 'Cancelled'] },
  registeredAt: { type: Date },
  cancelledAt: { type: Date, default: null },
  eventCodeSnapshot: { type: String, trim: true, uppercase: true, maxlength: 20, immutable: true },
  participant: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  team: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', default: null, immutable: true },
  entryType: { type: String, enum: ENTRY_TYPES, immutable: true },
  originalCaptain: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, immutable: true },
  originalTeamRoster: { type: [rosterSnapshotSchema], default: undefined, immutable: true },
  divisionSnapshot: { type: String, enum: ['A', 'B', 'C'], immutable: true },
  submittedAt: { type: Date, immutable: true },
  confirmedAt: { type: Date, default: null },
  withdrawnAt: { type: Date, default: null },
  expiredAt: { type: Date, default: null },
  withdrawnBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  withdrawalReason: { type: String, trim: true, maxlength: 500 },
  status: { type: String, enum: ENTRY_STATUSES },
  activeEntry: { type: Boolean, default: false },
  legacyEntry: { type: Boolean, default: false }
}, { timestamps: true });

registrationSchema.pre('validate', function validateRegistrationEntry() {
  if (!this.entryType && this.user && this.registrationStatus) {
    this.legacyEntry = true;
    this.entryType = 'Individual';
    this.participant = this.user;
    this.status = this.registrationStatus === 'Registered' ? 'Confirmed' : 'Withdrawn';
    this.submittedAt = this.submittedAt || this.registeredAt;
    this.confirmedAt = this.status === 'Confirmed'
      ? this.confirmedAt || this.registeredAt || this.submittedAt
      : null;
    this.withdrawnAt = this.status === 'Withdrawn'
      ? this.withdrawnAt || this.cancelledAt || this.submittedAt
      : null;
  }

  if (!this.entryType && !this.status) {
    this.legacyEntry = true;
    if (!this.user) this.invalidate('user', 'A participant is required.');
    if (!this.registrationStatus) this.invalidate('registrationStatus', 'Registration status is required.');
    if (!this.registeredAt) this.invalidate('registeredAt', 'Registration timestamp is required.');
    return;
  }

  if (!this.entryType) {
    this.invalidate('entryType', 'Registration entry type is required.');
    return;
  }
  if (!this.status) {
    this.invalidate('status', 'Registration entry status is required.');
    return;
  }

  this.activeEntry = ACTIVE_ENTRY_STATUSES.includes(this.status);
  if (this.status === 'Confirmed' && !this.confirmedAt) {
    this.confirmedAt = this.submittedAt || new Date();
  }
  if (this.status === 'Withdrawn' && !this.withdrawnAt) {
    this.withdrawnAt = new Date();
  }

  if (!this.submittedAt) this.invalidate('submittedAt', 'Submission timestamp is required.');
  if (this.entryType === 'Individual') {
    if (!this.participant) this.invalidate('participant', 'Individual entries require a participant.');
    if (!this.divisionSnapshot && !this.legacyEntry) this.invalidate('divisionSnapshot', 'A division snapshot is required.');
    if (this.team) this.invalidate('team', 'Individual entries cannot reference a team.');
  }
  if (this.entryType === 'Team') {
    if (!this.team) this.invalidate('team', 'Team entries require a team.');
    if (!this.originalCaptain) this.invalidate('originalCaptain', 'Team entries require the original captain.');
    if (!this.divisionSnapshot && !this.legacyEntry) this.invalidate('divisionSnapshot', 'A division snapshot is required.');
    const roster = this.originalTeamRoster || [];
    if (roster.length < TEAM_MIN_MEMBERS || roster.length > TEAM_MAX_MEMBERS) {
      this.invalidate('originalTeamRoster', `Team snapshots must contain ${TEAM_MIN_MEMBERS}–${TEAM_MAX_MEMBERS} members, including the captain.`);
    }
    if (this.originalCaptain && !roster.some(({ participant }) =>
      String(participant) === String(this.originalCaptain))) {
      this.invalidate('originalTeamRoster', 'The original captain must be included in the roster snapshot.');
    }
    if (new Set(roster.map(({ participant }) => String(participant))).size !== roster.length) {
      this.invalidate('originalTeamRoster', 'A team roster cannot contain duplicate participants.');
    }
  }
});

registrationSchema.index(
  { event: 1, participant: 1 },
  {
    unique: true,
    name: 'unique_active_individual_event_entry',
    partialFilterExpression: { entryType: 'Individual', activeEntry: true }
  }
);
registrationSchema.index(
  { event: 1, team: 1 },
  {
    unique: true,
    name: 'unique_active_team_event_entry',
    partialFilterExpression: { entryType: 'Team', activeEntry: true }
  }
);
registrationSchema.index(
  { event: 1, 'originalTeamRoster.participant': 1 },
  {
    unique: true,
    name: 'unique_active_team_entry_per_participant_event',
    partialFilterExpression: { entryType: 'Team', activeEntry: true }
  }
);
registrationSchema.index({ event: 1, status: 1, divisionSnapshot: 1, submittedAt: 1 }, {
  name: 'entries_by_event_waitlist_priority'
});
registrationSchema.index({ event: 1, status: 1, divisionSnapshot: 1, submittedAt: 1, _id: 1 }, {
  name: 'entries_by_event_waitlist_stable_order'
});
registrationSchema.index({ participant: 1, event: 1, submittedAt: -1 }, {
  name: 'entries_by_participant_and_event'
});
registrationSchema.index({ user: 1, event: 1, registeredAt: -1 }, {
  name: 'legacy_entries_by_user_and_event'
});
registrationSchema.index({ participant: 1, status: 1, submittedAt: -1 });
registrationSchema.index({ team: 1, status: 1 });
registrationSchema.index({ user: 1, registeredAt: -1 });
registrationSchema.index({ event: 1 }, { name: 'registrations_by_event' });

const Registration = mongoose.model('Registration', registrationSchema);
export const RegistrationEntry = Registration;
export default Registration;
