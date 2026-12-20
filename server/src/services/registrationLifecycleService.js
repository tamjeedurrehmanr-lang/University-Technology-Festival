import Event from '../models/Event.js';
import Notification from '../models/Notification.js';
import Registration from '../models/Registration.js';
import Team from '../models/Team.js';
import TeamInvitation from '../models/TeamInvitation.js';
import TeamMembership from '../models/TeamMembership.js';
import User from '../models/User.js';
import { getFestival } from './festivalService.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { runAtomicMutation } from './atomicMutation.js';
import { createNotification } from './notificationService.js';
import { getConfirmedEntryUsage, getRegistrationCountsForEvent } from './registrationStatsService.js';
import { ensureInvoice } from './financialService.js';

function inSession(query, session) {
  return session ? query.session(session) : query;
}

function sessionOptions(session) {
  return session ? { session } : {};
}

function entryRecipientIds(entry) {
  if (entry.entryType === 'Team') {
    return [...new Set((entry.originalTeamRoster || []).map(({ participant }) => String(participant)))];
  }
  const participant = entry.participant || entry.user;
  return participant ? [String(participant)] : [];
}

async function createEntryNotifications(entry, {
  notificationType,
  title,
  message,
  actionKey,
  session,
  trackedKeys
}) {
  for (const recipientId of entryRecipientIds(entry)) {
    const dedupeKey = `registration:${entry._id}:${actionKey}:${recipientId}`;
    const notification = await createNotification({
      recipientId,
      notificationType,
      title,
      message,
      dedupeKey,
      eventId: entry.event,
      registrationId: entry._id,
      ...(entry.team ? { teamId: entry.team } : {})
    }, { session });
    if (notification?.$locals?.createdByRequest) trackedKeys.push(dedupeKey);
  }
}

async function isEligibleForPromotion(entry) {
  const participantIds = entryRecipientIds(entry);
  if (!participantIds.length) return false;
  const users = await User.find({
    _id: { $in: participantIds },
    role: 'Participant',
    status: { $in: ['Active', null] }
  }).select('_id');
  if (users.length !== participantIds.length) return false;

  if (entry.entryType === 'Team') {
    const team = await Team.findById(entry.team).select('status event');
    if (!team || team.status !== 'Locked' || String(team.event) !== String(entry.event)) return false;
    const activeMembershipCount = await TeamMembership.countDocuments({
      team: team._id,
      event: entry.event,
      participant: { $in: participantIds },
      membershipStatus: 'Active'
    });
    if (activeMembershipCount !== participantIds.length) return false;
  }

  const allowances = await Promise.all(participantIds.map((id) => getConfirmedEntryUsage(id)));
  return allowances.every(({ remaining }) => remaining > 0);
}

export async function promoteEventWaitlistLocked(eventOrId, clock) {
  const event = eventOrId?._id ? eventOrId : await Event.findById(eventOrId);
  const now = new Date(clock);
  if (!event || event.status !== 'published' || now >= event.closesAt) return [];

  let counts = await getRegistrationCountsForEvent(event._id);
  const promoted = [];
  const attempted = new Set();
  while (counts.confirmedCount < event.capacity) {
    const waitingEntries = await Registration.find({
      event: event._id,
      status: 'Waiting List',
      activeEntry: true
    }).sort({ divisionSnapshot: 1, submittedAt: 1, _id: 1 });
    let candidate = null;
    for (const entry of waitingEntries) {
      if (attempted.has(String(entry._id))) continue;
      attempted.add(String(entry._id));
      if (await isEligibleForPromotion(entry)) {
        candidate = entry;
        break;
      }
    }
    if (!candidate) break;

    const confirmedAt = new Date();
    const state = { keys: [] };
    const result = await runAtomicMutation({
      mutate: async (session) => {
        const updated = await inSession(Registration.findOneAndUpdate(
          { _id: candidate._id, event: event._id, status: 'Waiting List', activeEntry: true },
          {
            $set: {
              status: 'Confirmed',
              confirmedAt,
              registrationStatus: 'Registered'
            }
          },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) return null;
        await ensureInvoice(updated, { session });
        await createEntryNotifications(updated, {
          notificationType: 'WaitingListPromoted',
          title: 'You have been promoted from the waiting list',
          message: `Your entry for ${event.title} is now confirmed.`,
          actionKey: 'promoted',
          session,
          trackedKeys: state.keys
        });
        return updated;
      },
      rollback: async () => {
        await Registration.updateOne(
          { _id: candidate._id, status: 'Confirmed', confirmedAt },
          { $set: { status: 'Waiting List', confirmedAt: null }, $unset: { registrationStatus: 1 } }
        );
        if (state.keys.length) await Notification.deleteMany({ dedupeKey: { $in: state.keys } });
      }
    });
    if (!result) continue;
    promoted.push(result);
    counts.confirmedCount += 1;
  }
  return promoted;
}

async function closeOneEvent(event, clock) {
  const state = {
    registrations: [],
    invitations: [],
    teams: new Map(),
    notificationKeys: []
  };
  return runAtomicMutation({
    mutate: async (session) => {
      const waiting = await inSession(Registration.find({
        event: event._id,
        status: 'Waiting List',
        activeEntry: true
      }), session);
      for (const entry of waiting) {
        const expiredAt = new Date();
        const updated = await inSession(Registration.findOneAndUpdate(
          { _id: entry._id, status: 'Waiting List', activeEntry: true },
          { $set: { status: 'Expired', activeEntry: false, expiredAt } },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) continue;
        state.registrations.push({
          id: updated._id,
          status: entry.status,
          activeEntry: entry.activeEntry,
          expiredAt: entry.expiredAt
        });
        await createEntryNotifications(updated, {
          notificationType: 'RegistrationExpired',
          title: 'Waiting-list entry expired',
          message: `Your waiting-list entry for ${event.title} expired when registration closed.`,
          actionKey: 'expired-at-close',
          session,
          trackedKeys: state.notificationKeys
        });
        if (updated.team) {
          const team = await inSession(Team.findOne({ _id: updated.team, status: 'Locked' }), session);
          if (team && !state.teams.has(String(team._id))) {
            state.teams.set(String(team._id), team.status);
            team.status = 'Recruiting';
            await team.save(sessionOptions(session));
          }
        }
      }

      const pendingInvitations = await inSession(TeamInvitation.find({
        event: event._id,
        status: 'Pending'
      }), session);
      for (const invitation of pendingInvitations) {
        const respondedAt = new Date();
        const updated = await inSession(TeamInvitation.findOneAndUpdate(
          { _id: invitation._id, status: 'Pending' },
          { $set: { status: 'Expired', respondedAt } },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) continue;
        state.invitations.push({
          id: updated._id,
          status: invitation.status,
          respondedAt: invitation.respondedAt
        });
        if (updated.recipient) {
          const dedupeKey = `invitation:${updated._id}:expired`;
          const notification = await createNotification({
            recipientId: updated.recipient,
            notificationType: 'InvitationExpired',
            title: 'Team invitation expired',
            message: `Your invitation for ${event.title} expired when registration closed.`,
            dedupeKey,
            eventId: event._id,
            teamId: updated.team,
            invitationId: updated._id
          }, { session });
          if (notification?.$locals?.createdByRequest) state.notificationKeys.push(dedupeKey);
        }
      }
      return {
        expiredEntries: state.registrations.length,
        expiredInvitations: state.invitations.length
      };
    },
    rollback: async () => {
      for (const registration of state.registrations) {
        const update = {
          $set: { status: registration.status, activeEntry: registration.activeEntry }
        };
        if (registration.expiredAt) update.$set.expiredAt = registration.expiredAt;
        else update.$unset = { expiredAt: 1 };
        await Registration.updateOne(
          { _id: registration.id, status: 'Expired' },
          update
        );
      }
      for (const invitation of state.invitations) {
        await TeamInvitation.updateOne(
          { _id: invitation.id, status: 'Expired' },
          { $set: { status: invitation.status, respondedAt: invitation.respondedAt } }
        );
      }
      for (const [teamId, status] of state.teams) {
        await Team.updateOne({ _id: teamId }, { $set: { status } });
      }
      if (state.notificationKeys.length) {
        await Notification.deleteMany({ dedupeKey: { $in: state.notificationKeys } });
      }
    }
  });
}

export async function processFestivalLifecycleAtClock(clock, { lock = true } = {}) {
  const run = async () => {
    const now = new Date(clock);
    if (Number.isNaN(now.getTime())) throw new TypeError('A valid server-side festival clock is required.');
    const dueEvents = await Event.find({ status: 'published', closesAt: { $lte: now } })
      .sort({ closesAt: 1, code: 1 });
    const closed = [];
    for (const event of dueEvents) {
      closed.push({ eventId: event._id, eventCode: event.code, ...(await closeOneEvent(event, now)) });
    }

    const openEvents = await Event.find({
      status: 'published',
      opensAt: { $lte: now },
      closesAt: { $gt: now }
    }).sort({ closesAt: 1, code: 1 });
    const promotions = [];
    for (const event of openEvents) {
      const entries = await promoteEventWaitlistLocked(event, now);
      if (entries.length) promotions.push({ eventId: event._id, promotedCount: entries.length });
    }
    return { closed, promotions };
  };
  return lock ? withFestivalMutationLock(run, { waitForLock: true }) : run();
}

export async function closeEventsAtClock(clock, options) {
  const result = await processFestivalLifecycleAtClock(clock, options);
  return result.closed;
}

export async function closeEventsAtCurrentFestivalClock() {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    if (!festival?.festivalClock) return { closed: [], promotions: [] };
    return processFestivalLifecycleAtClock(festival.festivalClock, { lock: false });
  }, { waitForLock: true });
}
