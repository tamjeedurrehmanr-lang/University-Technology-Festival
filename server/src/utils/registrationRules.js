export const TEAM_MIN_MEMBERS = 2;
export const TEAM_MAX_MEMBERS = 4;
export const MAX_CONFIRMED_ENTRIES_PER_PARTICIPANT = 3;

export const TEAM_STATUSES = ['Recruiting', 'Locked', 'Disbanded'];
export const MEMBERSHIP_STATUSES = ['Active', 'Left', 'Removed'];
export const INVITATION_STATUSES = ['Pending', 'Accepted', 'Declined', 'Revoked', 'Expired'];
export const ENTRY_TYPES = ['Individual', 'Team'];
export const ENTRY_STATUSES = ['Confirmed', 'Waiting List', 'Withdrawn', 'Expired', 'Rejected'];
export const NOTIFICATION_TYPES = [
  'TeamInvitation',
  'InvitationRevoked',
  'InvitationAccepted',
  'InvitationDeclined',
  'InvitationExpired',
  'RegistrationConfirmed',
  'WaitingListJoined',
  'WaitingListPromoted',
  'RegistrationWithdrawn',
  'RegistrationExpired',
  'OrganizerWithdrawal',
  'TeamWithdrawal',
  'TeamRegistrationConfirmed',
  'TeamWaitingListJoined',
  'EventClosing',
  'CaptaincyTransferred',
  'TeamMemberJoined',
  'TeamMemberLeft'
];

export const ACTIVE_ENTRY_STATUSES = ['Confirmed', 'Waiting List'];
