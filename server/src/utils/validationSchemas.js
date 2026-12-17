import { z } from 'zod';

const emailSchema = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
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
  })
};
