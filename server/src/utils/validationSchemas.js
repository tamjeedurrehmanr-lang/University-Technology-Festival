import { z } from 'zod';
import {
  ENTRY_STATUSES,
  ENTRY_TYPES,
  INVITATION_STATUSES,
  MEMBERSHIP_STATUSES,
  NOTIFICATION_TYPES,
  TEAM_MAX_MEMBERS,
  TEAM_MIN_MEMBERS,
  TEAM_STATUSES
} from './registrationRules.js';

const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Use a valid record ID.');
const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Use a valid event date.');
const timeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Use a valid 24-hour time.');
const venueSchema = z.string().trim().min(2).max(200);
const imageUrlSchema = z.string().trim().url().max(2048).refine((value) => {
  try {
    const protocol = new URL(value).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}, 'Event image must use HTTP or HTTPS.');
const eventFields = {
  code: z.string().trim().regex(/^[A-Z0-9]+$/, 'Event code must use uppercase English letters and digits.').max(20),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(2).max(4000),
  format: z.enum(['Workshop', 'Competition']),
  capacity: z.coerce.number().int().min(1).max(20),
  fee: z.coerce.number().int().min(0).max(4500),
  eventDate: dateOnlySchema.optional(),
  eventStartTime: timeSchema.optional(),
  eventEndTime: timeSchema.optional(),
  venue: venueSchema.optional(),
  imageUrl: imageUrlSchema.optional(),
  opensAt: z.coerce.date(),
  closesAt: z.coerce.date()
};

function validateEventSchedule(value, context) {
  const schedule = [value.eventDate, value.eventStartTime, value.eventEndTime, value.venue];
  if (schedule.some((item) => item !== undefined) && schedule.some((item) => item === undefined)) {
    context.addIssue({
      code: 'custom',
      message: 'Event date, start time, end time, and venue must be provided together.',
      path: ['eventDate']
    });
  }
  if (value.eventStartTime && value.eventEndTime && value.eventStartTime >= value.eventEndTime) {
    context.addIssue({
      code: 'custom',
      message: 'Event start time must be before its end time.',
      path: ['eventEndTime']
    });
  }
}

const eventSchema = z.object(eventFields).superRefine((value, context) => {
  if (value.opensAt >= value.closesAt) {
    context.addIssue({
      code: 'custom',
      message: 'Registration opening must be before closing.',
      path: ['closesAt']
    });
  }
  validateEventSchedule(value, context);
});
const eventCreateSchema = z.object({
  ...eventFields,
  eventDate: dateOnlySchema,
  eventStartTime: timeSchema,
  eventEndTime: timeSchema,
  venue: venueSchema
}).superRefine((value, context) => {
  if (value.opensAt >= value.closesAt) {
    context.addIssue({
      code: 'custom',
      message: 'Registration opening must be before closing.',
      path: ['closesAt']
    });
  }
  validateEventSchedule(value, context);
});

const rosterSchema = z.array(objectIdSchema)
  .min(TEAM_MIN_MEMBERS, `Teams require at least ${TEAM_MIN_MEMBERS} members, including the captain.`)
  .max(TEAM_MAX_MEMBERS, `Teams may have at most ${TEAM_MAX_MEMBERS} members, including the captain.`)
  .refine((members) => new Set(members).size === members.length, 'A team roster cannot contain duplicate participants.');

export const schemas = {
  registration: z.object({
    name: z.string().trim().min(2).max(100),
    email: emailSchema,
    password: z.string().min(10).max(128),
    university: z.string().trim().min(2).max(120),
    division: z.enum(['A', 'B', 'C'])
  }),
  login: z.object({
    email: emailSchema,
    password: z.string().min(1).max(128)
  }),
  event: eventSchema,
  eventCreate: eventCreateSchema,
  profile: z.object({
    name: z.string().trim().min(2).max(100),
    university: z.string().trim().min(2).max(120)
  }).strict(),
  festival: z.object({
    title: z.string().trim().min(2).max(120),
    startDate: z.string(),
    openingTime: z.string(),
    closingTime: z.string(),
    festivalClock: z.coerce.date()
  }),
  staffUser: z.object({
    name: z.string().trim().min(2).max(100),
    email: emailSchema,
    password: z.string().min(10).max(128),
    role: z.enum(['Organizer', 'Judge'])
  }),
  accountRole: z.enum(['Admin', 'Organizer', 'Participant', 'Judge']),
  teamCreate: z.object({
    name: z.string().trim().min(2).max(80)
      .refine((value) => !/[\u0000-\u001F\u007F]/.test(value), 'Team name contains unsupported control characters.')
      .transform((value) => value.replace(/\s+/g, ' ')),
    eventId: objectIdSchema
  }).strict(),
  teamTransfer: z.object({
    participantId: objectIdSchema
  }).strict(),
  teamRecord: z.object({
    name: z.string().trim().min(2).max(80),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]+$/).max(24),
    eventId: objectIdSchema,
    captainId: objectIdSchema,
    status: z.enum(TEAM_STATUSES)
  }).strict(),
  teamRoster: z.object({
    captainId: objectIdSchema,
    participantIds: rosterSchema
  }).strict().superRefine((value, context) => {
    if (!value.participantIds.includes(value.captainId)) {
      context.addIssue({
        code: 'custom',
        message: 'The captain must be included in the team roster.',
        path: ['participantIds']
      });
    }
  }),
  teamInvitationCreate: z.object({
    teamId: objectIdSchema,
    recipientEmail: emailSchema
  }).strict(),
  registrationEntryCreate: z.object({
    eventId: objectIdSchema,
    entryType: z.enum(ENTRY_TYPES),
    teamId: objectIdSchema.optional()
  }).strict().superRefine((value, context) => {
    if (value.entryType === 'Team' && !value.teamId) {
      context.addIssue({
        code: 'custom',
        message: 'Team entries require a team ID.',
        path: ['teamId']
      });
    }
    if (value.entryType === 'Individual' && value.teamId) {
      context.addIssue({
        code: 'custom',
        message: 'Individual entries cannot include a team ID.',
        path: ['teamId']
      });
    }
  }),
  organizerWithdrawal: z.object({
    reason: z.string().trim().min(5).max(500)
  }).strict(),
  teamMembershipRecord: z.object({
    teamId: objectIdSchema,
    eventId: objectIdSchema,
    participantId: objectIdSchema,
    membershipStatus: z.enum(MEMBERSHIP_STATUSES),
    joinedAt: z.coerce.date(),
    leftAt: z.coerce.date().nullable().optional()
  }).strict().superRefine((value, context) => {
    if (value.membershipStatus === 'Active' && value.leftAt) {
      context.addIssue({
        code: 'custom',
        message: 'Active memberships cannot have a left timestamp.',
        path: ['leftAt']
      });
    }
    if (value.membershipStatus !== 'Active' && !value.leftAt) {
      context.addIssue({
        code: 'custom',
        message: 'Historical memberships require a left timestamp.',
        path: ['leftAt']
      });
    }
  }),
  teamInvitationRecord: z.object({
    teamId: objectIdSchema,
    eventId: objectIdSchema,
    inviterId: objectIdSchema,
    recipientId: objectIdSchema.nullable().optional(),
    recipientEmail: emailSchema,
    status: z.enum(INVITATION_STATUSES),
    createdAt: z.coerce.date().optional(),
    respondedAt: z.coerce.date().nullable().optional(),
    expiresAt: z.coerce.date(),
    revokedAt: z.coerce.date().nullable().optional()
  }).strict().superRefine((value, context) => {
    if (['Accepted', 'Declined'].includes(value.status) && !value.respondedAt) {
      context.addIssue({
        code: 'custom',
        message: 'Responded invitations require a response timestamp.',
        path: ['respondedAt']
      });
    }
    if (value.status === 'Revoked' && !value.revokedAt) {
      context.addIssue({
        code: 'custom',
        message: 'Revoked invitations require a revocation timestamp.',
        path: ['revokedAt']
      });
    }
  }),
  registrationEntryRecord: z.object({
    eventId: objectIdSchema,
    eventCodeSnapshot: z.string().trim().toUpperCase().max(20).optional(),
    participantId: objectIdSchema.optional(),
    teamId: objectIdSchema.optional(),
    entryType: z.enum(ENTRY_TYPES),
    originalCaptainId: objectIdSchema.optional(),
    originalTeamRoster: z.array(z.object({
      participantId: objectIdSchema,
      name: z.string().trim().min(2).max(100),
      university: z.string().trim().max(120).optional(),
      division: z.enum(['A', 'B', 'C'])
    }).strict()).optional(),
    divisionSnapshot: z.enum(['A', 'B', 'C']),
    submittedAt: z.coerce.date(),
    confirmedAt: z.coerce.date().nullable().optional(),
    withdrawnAt: z.coerce.date().nullable().optional(),
    expiredAt: z.coerce.date().nullable().optional(),
    withdrawnById: objectIdSchema.nullable().optional(),
    withdrawalReason: z.string().trim().max(500).optional(),
    status: z.enum(ENTRY_STATUSES)
  }).strict().superRefine((value, context) => {
    if (value.entryType === 'Individual' && (!value.participantId || value.teamId)) {
      context.addIssue({
        code: 'custom',
        message: 'Individual entries require a participant and cannot reference a team.',
        path: ['participantId']
      });
    }
    if (value.entryType === 'Team') {
      if (!value.teamId || !value.originalCaptainId || !value.originalTeamRoster) {
        context.addIssue({
          code: 'custom',
          message: 'Team entries require a team, original captain, and roster snapshot.',
          path: ['teamId']
        });
      } else {
        const roster = value.originalTeamRoster;
        if (new Set(roster.map(({ participantId }) => participantId)).size !== roster.length) {
          context.addIssue({
            code: 'custom',
            message: 'A team roster snapshot cannot contain duplicate participants.',
            path: ['originalTeamRoster']
          });
        }
        if (roster.length < TEAM_MIN_MEMBERS || roster.length > TEAM_MAX_MEMBERS) {
          context.addIssue({
            code: 'custom',
            message: `Team snapshots must contain ${TEAM_MIN_MEMBERS}–${TEAM_MAX_MEMBERS} members, including the captain.`,
            path: ['originalTeamRoster']
          });
        }
        if (!roster.some(({ participantId }) => participantId === value.originalCaptainId)) {
          context.addIssue({
            code: 'custom',
            message: 'The original captain must be included in the roster snapshot.',
            path: ['originalTeamRoster']
          });
        }
      }
    }
    if (value.status === 'Confirmed' && !value.confirmedAt) {
      context.addIssue({
        code: 'custom',
        message: 'Confirmed entries require a confirmation timestamp.',
        path: ['confirmedAt']
      });
    }
    if (value.status === 'Withdrawn' && !value.withdrawnAt) {
      context.addIssue({
        code: 'custom',
        message: 'Withdrawn entries require a withdrawal timestamp.',
        path: ['withdrawnAt']
      });
    }
  }),
  notificationCreate: z.object({
    recipientId: objectIdSchema,
    notificationType: z.enum(NOTIFICATION_TYPES),
    title: z.string().trim().min(1).max(120),
    message: z.string().trim().min(1).max(1000),
    dedupeKey: z.string().trim().min(1).max(180).optional(),
    eventId: objectIdSchema.optional(),
    registrationId: objectIdSchema.optional(),
    teamId: objectIdSchema.optional(),
    invitationId: objectIdSchema.optional()
  }).strict(),
  notificationRecord: z.object({
    recipientId: objectIdSchema,
    notificationType: z.enum(NOTIFICATION_TYPES),
    title: z.string().trim().min(1).max(120),
    message: z.string().trim().min(1).max(1000),
    dedupeKey: z.string().trim().min(1).max(180).optional(),
    eventId: objectIdSchema.nullable().optional(),
    registrationId: objectIdSchema.nullable().optional(),
    teamId: objectIdSchema.nullable().optional(),
    invitationId: objectIdSchema.nullable().optional(),
    isRead: z.boolean().optional(),
    readAt: z.coerce.date().nullable().optional()
  }).strict().superRefine((value, context) => {
    if (value.isRead && !value.readAt) {
      context.addIssue({
        code: 'custom',
        message: 'Read notifications require a read timestamp.',
        path: ['readAt']
      });
    }
    if (value.isRead === false && value.readAt) {
      context.addIssue({
        code: 'custom',
        message: 'Unread notifications cannot have a read timestamp.',
        path: ['readAt']
      });
    }
  }),
  notificationsQuery: z.object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    unreadOnly: z.enum(['true', 'false']).default('false'),
    readOnly: z.enum(['true', 'false']).default('false')
  }).strict().superRefine((value, context) => {
    if (value.unreadOnly === 'true' && value.readOnly === 'true') {
      context.addIssue({
        code: 'custom',
        message: 'Choose either read or unread notifications, not both.',
        path: ['readOnly']
      });
    }
  }),
  accountStatus: z.enum(['Active', 'Suspended', 'Disabled']),
  division: z.enum(['A', 'B', 'C']),
  recordId: objectIdSchema
};
