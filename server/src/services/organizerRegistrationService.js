import Event from '../models/Event.js';
import Notification from '../models/Notification.js';
import Registration from '../models/Registration.js';
import Team from '../models/Team.js';
import User from '../models/User.js';
import HttpError from '../utils/HttpError.js';
import { schemas } from '../utils/validationSchemas.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { getFestival } from './festivalService.js';
import { getConfirmedEntryUsage, getRegistrationCountsForEvent } from './registrationStatsService.js';
import { createNotification } from './notificationService.js';
import { promoteEventWaitlistLocked } from './registrationLifecycleService.js';
import { runAtomicMutation } from './atomicMutation.js';

function parseId(value, label) {
  const parsed = schemas.recordId.safeParse(String(value));
  if (!parsed.success) throw new HttpError(400, `Invalid ${label} ID.`);
  return parsed.data;
}

function registrationStatus(entry) {
  return entry.status || (entry.registrationStatus === 'Registered' ? 'Confirmed' : 'Withdrawn');
}

function priorityOrder(left, right) {
  const division = { A: 0, B: 1, C: 2 };
  return (division[left.divisionSnapshot] ?? 3) - (division[right.divisionSnapshot] ?? 3) ||
    new Date(left.submittedAt || left.registeredAt) - new Date(right.submittedAt || right.registeredAt) ||
    String(left._id).localeCompare(String(right._id));
}

function entryRecipients(entry) {
  if (entry.entryType === 'Team') {
    return [...new Set((entry.originalTeamRoster || []).map(({ participant }) => String(participant)))];
  }
  const participant = entry.participant || entry.user;
  return participant ? [String(participant._id || participant)] : [];
}

async function waitingListBlockers(entry) {
  const participantIds = entryRecipients(entry);
  const users = await User.find({ _id: { $in: participantIds } })
    .select('name role status');
  const userById = new Map(users.map((user) => [String(user._id), user]));
  const blockers = [];
  for (const id of participantIds) {
    const user = userById.get(id);
    if (!user || user.role !== 'Participant' || !['Active', null].includes(user.status)) {
      blockers.push({ participantId: id, name: user?.name || 'Unknown participant', reason: 'Account is not active.' });
      continue;
    }
    const allowance = await getConfirmedEntryUsage(id);
    if (allowance.remaining <= 0) {
      blockers.push({ participantId: id, name: user.name, reason: 'Confirmed-entry limit reached.' });
    }
  }
  return blockers;
}

function entryView(entry, event) {
  return {
    _id: entry._id,
    status: registrationStatus(entry),
    entryType: entry.entryType || 'Individual',
    submittedAt: entry.submittedAt || entry.registeredAt,
    confirmedAt: entry.confirmedAt || null,
    withdrawnAt: entry.withdrawnAt || entry.cancelledAt || null,
    withdrawalReason: entry.withdrawalReason || null,
    withdrawnBy: entry.withdrawnBy || null,
    divisionSnapshot: entry.divisionSnapshot || null,
    participant: entry.participant || entry.user,
    team: entry.team,
    originalCaptain: entry.originalCaptain,
    originalTeamRoster: entry.originalTeamRoster || [],
    event: { _id: event._id, code: event.code, title: event.title }
  };
}

async function requireOwnedEvent(eventId, organizerId) {
  const event = await Event.findOne({ _id: parseId(eventId, 'event'), organizer: organizerId });
  if (!event) throw new HttpError(404, 'Event not found.');
  return event;
}

async function eventRegistrationReport(event) {
  const [entries, counts] = await Promise.all([
    Registration.find({ event: event._id })
      .sort({ submittedAt: 1, _id: 1 })
      .populate('participant', 'name email university division role status')
      .populate('user', 'name email university division role status')
      .populate('originalCaptain', 'name email university division role status')
      .populate('team', 'name code status')
      .lean(),
    getRegistrationCountsForEvent(event._id)
  ]);
  const confirmedEntries = entries
    .filter((entry) => registrationStatus(entry) === 'Confirmed')
    .map((entry) => entryView(entry, event));
  const waitingEntries = entries
    .filter((entry) => registrationStatus(entry) === 'Waiting List')
    .sort(priorityOrder);
  const waitingList = await Promise.all(waitingEntries.map(async (entry, index) => ({
    ...entryView(entry, event),
    priority: index + 1,
    blockers: await waitingListBlockers(entry)
  })));
  const history = entries
    .filter((entry) => !['Confirmed', 'Waiting List'].includes(registrationStatus(entry)))
    .map((entry) => entryView(entry, event));
  return {
    event: {
      _id: event._id,
      code: event.code,
      title: event.title,
      format: event.format,
      status: event.status,
      capacity: event.capacity,
      confirmedRegistrationCount: counts.confirmedCount,
      availableSeats: Math.max(0, event.capacity - counts.confirmedCount),
      waitingListSize: counts.waitingListCount,
      registrationClosesAt: event.closesAt
    },
    confirmedEntries,
    waitingList,
    history
  };
}

export async function listOrganizerEventRegistrations(eventId, organizerId) {
  return eventRegistrationReport(await requireOwnedEvent(eventId, organizerId));
}

export async function listAdminEventRegistrations(eventId) {
  const event = await Event.findById(parseId(eventId, 'event'));
  if (!event) throw new HttpError(404, 'Event not found.');
  return eventRegistrationReport(event);
}

export async function withdrawOrganizerRegistration(eventId, registrationId, organizerId, input) {
  const data = schemas.organizerWithdrawal.safeParse(input);
  if (!data.success) throw new HttpError(400, 'A valid withdrawal reason of 5–500 characters is required.');
  const entryId = parseId(registrationId, 'registration');
  return withFestivalMutationLock(async () => {
    const event = await requireOwnedEvent(eventId, organizerId);
    const entry = await Registration.findOne({
      _id: entryId,
      event: event._id,
      status: { $in: ['Confirmed', 'Waiting List'] },
      activeEntry: true
    });
    if (!entry) throw new HttpError(404, 'Active registration entry not found for this event.');
    const withdrawnAt = new Date();
    const notificationKeys = [];
    const team = entry.team ? await Team.findById(entry.team) : null;
    const previousTeamStatus = team?.status;
    const updatedEntry = await runAtomicMutation({
      mutate: async (session) => {
        const updated = await Registration.findOneAndUpdate(
          { _id: entry._id, event: event._id, status: { $in: ['Confirmed', 'Waiting List'] }, activeEntry: true },
          {
            $set: {
              status: 'Withdrawn',
              activeEntry: false,
              withdrawnAt,
              withdrawnBy: organizerId,
              withdrawalReason: data.data.reason,
              registrationStatus: 'Cancelled',
              cancelledAt: withdrawnAt
            }
          },
          { returnDocument: 'after', runValidators: true, ...(session ? { session } : {}) }
        );
        if (!updated) throw new HttpError(409, 'This registration entry has already been withdrawn.');
        if (team) {
          team.status = 'Recruiting';
          await team.save(session ? { session } : undefined);
        }
        const recipients = entryRecipients(updated);
        for (const recipientId of recipients) {
          const dedupeKey = `registration:${updated._id}:organizer-withdrawal:${recipientId}`;
          const notification = await createNotification({
            recipientId,
            notificationType: 'OrganizerWithdrawal',
            title: 'Event registration withdrawn by organizer',
            message: `Your entry for ${event.title} was withdrawn by the organizer. Reason: ${data.data.reason}`,
            dedupeKey,
            eventId: event._id,
            registrationId: updated._id,
            ...(updated.team ? { teamId: updated.team } : {})
          }, { session });
          if (notification?.$locals?.createdByRequest) notificationKeys.push(dedupeKey);
        }
        return updated;
      },
      rollback: async () => {
        const set = {
          status: entry.status,
          activeEntry: entry.activeEntry,
          withdrawnAt: entry.withdrawnAt,
          withdrawnBy: entry.withdrawnBy,
          withdrawalReason: entry.withdrawalReason,
          registrationStatus: entry.registrationStatus,
          cancelledAt: entry.cancelledAt
        };
        const unset = {};
        for (const key of Object.keys(set)) {
          if (set[key] === undefined) {
            delete set[key];
            unset[key] = 1;
          }
        }
        await Registration.updateOne(
          { _id: entry._id, status: 'Withdrawn', withdrawnAt },
          { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }
        );
        if (team) await Team.updateOne({ _id: team._id }, { $set: { status: previousTeamStatus } });
        if (notificationKeys.length) await Notification.deleteMany({ dedupeKey: { $in: notificationKeys } });
      }
    });

    const festival = await getFestival();
    const clock = festival?.festivalClock || new Date(0);
    let promotionPending = false;
    let promotedCount = 0;
    if (clock < event.closesAt) {
      try {
        promotedCount = (await promoteEventWaitlistLocked(event, clock)).length;
      } catch (error) {
        promotionPending = true;
        console.error('Waitlist promotion after organizer withdrawal failed; retry during lifecycle processing.', {
          eventId: String(event._id),
          errorName: error?.name || 'Error'
        });
      }
    }
    return {
      registration: entryView(updatedEntry, event),
      promotionPending,
      promotedCount,
      message: promotionPending
        ? 'The entry was withdrawn. Waiting-list promotion is pending and will be retried.'
        : 'The entry was withdrawn and affected participants were notified.'
    };
  }, { waitForLock: true });
}
