import { randomBytes } from 'node:crypto';
import Event from '../models/Event.js';
import Notification from '../models/Notification.js';
import Registration from '../models/Registration.js';
import Team from '../models/Team.js';
import TeamInvitation from '../models/TeamInvitation.js';
import TeamMembership from '../models/TeamMembership.js';
import User from '../models/User.js';
import HttpError from '../utils/HttpError.js';
import { eventState } from '../utils/festival.js';
import { TEAM_MAX_MEMBERS, TEAM_MIN_MEMBERS } from '../utils/registrationRules.js';
import { schemas } from '../utils/validationSchemas.js';
import { runAtomicMutation } from './atomicMutation.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { getFestival } from './festivalService.js';
import { getConfirmedEntryUsage, getRegistrationCountsForEvent } from './registrationStatsService.js';
import { requireParticipant } from './registrationFoundation.js';
import { createNotification } from './notificationService.js';
import { promoteEventWaitlistLocked } from './registrationLifecycleService.js';
import { ensureInvoice } from './financialService.js';

function sessionQuery(query, session) {
  return session ? query.session(session) : query;
}

function sessionOptions(session) {
  return session ? { session } : {};
}

function requireClock(festival) {
  if (!festival) throw new HttpError(409, 'Festival settings must be configured before team actions.');
  return new Date(festival.festivalClock);
}

function parseId(id, label) {
  const parsed = schemas.recordId.safeParse(String(id));
  if (!parsed.success) throw new HttpError(400, `Invalid ${label} ID.`);
  return parsed.data;
}

function requireOpenCompetition(event, clock) {
  if (!event || event.status !== 'published') {
    throw new HttpError(404, 'Published Competition event not found.');
  }
  if (event.format !== 'Competition') throw new HttpError(400, 'This action is only available for Competition events.');
  if (eventState(event, clock) !== 'Open') throw new HttpError(409, 'Competition registration is not open.');
}

function activeRegistrationFilter(eventId, participantId) {
  return {
    event: eventId,
    $or: [
      { participant: participantId, status: { $in: ['Confirmed', 'Waiting List'] } },
      { 'originalTeamRoster.participant': participantId, status: { $in: ['Confirmed', 'Waiting List'] } },
      { user: participantId, status: { $exists: false }, registrationStatus: 'Registered' }
    ]
  };
}

async function findActiveRegistration(eventId, participantId, session) {
  return sessionQuery(Registration.findOne(activeRegistrationFilter(eventId, participantId)), session);
}

async function findActiveMembership(eventId, participantId, session) {
  return sessionQuery(TeamMembership.findOne({
    event: eventId,
    participant: participantId,
    membershipStatus: 'Active'
  }), session);
}

async function pendingInvitationCount(teamId, clock, session) {
  return sessionQuery(TeamInvitation.countDocuments({
    team: teamId,
    status: 'Pending',
    expiresAt: { $gt: clock }
  }), session);
}

async function activeMemberships(teamId, session) {
  return sessionQuery(TeamMembership.find({
    team: teamId,
    membershipStatus: 'Active'
  }).sort({ joinedAt: 1 }), session);
}

async function activeMemberCount(team, session) {
  const memberships = await activeMemberships(team._id, session);
  if (memberships.some(({ participant }) => String(participant) === String(team.captain))) {
    return memberships.length;
  }
  return memberships.length + 1;
}

async function expirePendingInvitations(filter, clock, session, mutationState) {
  const query = TeamInvitation.find({ ...filter, status: 'Pending' })
    .select('_id status respondedAt revokedAt recipient team event');
  const invitations = await sessionQuery(query, session);
  if (!invitations.length) return 0;
  if (mutationState) {
    mutationState.expiredInvitations.push(...invitations.map((invitation) => ({
      id: invitation._id,
      status: invitation.status,
      respondedAt: invitation.respondedAt,
      revokedAt: invitation.revokedAt
    })));
  }
  await TeamInvitation.updateMany(
    { _id: { $in: invitations.map(({ _id }) => _id) }, status: 'Pending' },
    { $set: { status: 'Expired', respondedAt: new Date() } },
    sessionOptions(session)
  );
  for (const invitation of invitations) {
    if (!invitation.recipient) continue;
    const dedupeKey = `invitation:${invitation._id}:expired`;
    const notification = await createNotification({
      recipientId: invitation.recipient,
      notificationType: 'InvitationExpired',
      title: 'Team invitation expired',
      message: 'Your outstanding invitation for this Competition expired because it could no longer be accepted.',
      dedupeKey,
      eventId: invitation.event,
      teamId: invitation.team,
      invitationId: invitation._id
    }, { session });
    if (notification?.$locals?.createdByRequest) mutationState?.notificationKeys?.push(dedupeKey);
  }
  return invitations.length;
}

async function restoreExpiredInvitations(invitations) {
  for (const invitation of invitations || []) {
    await TeamInvitation.updateOne(
      { _id: invitation.id },
      {
        $set: {
          status: invitation.status,
          respondedAt: invitation.respondedAt,
          revokedAt: invitation.revokedAt
        }
      }
    );
  }
}

async function expireStaleInvitations(filter, clock) {
  const invitations = await TeamInvitation.find({
    ...filter,
    status: 'Pending',
    expiresAt: { $lte: clock }
  });
  for (const invitation of invitations) {
    const state = { notificationKeys: [] };
    await runAtomicMutation({
      mutate: async (session) => {
        const updated = await sessionQuery(TeamInvitation.findOneAndUpdate(
          { _id: invitation._id, status: 'Pending', expiresAt: { $lte: clock } },
          { $set: { status: 'Expired', respondedAt: new Date() } },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated || !updated.recipient) return updated;
        await addTeamNotification(state, {
          recipientId: updated.recipient,
          notificationType: 'InvitationExpired',
          title: 'Team invitation expired',
          message: 'Your team invitation expired when Competition registration closed.',
          dedupeKey: `invitation:${updated._id}:expired`,
          eventId: updated.event,
          teamId: updated.team,
          invitationId: updated._id
        }, session);
        return updated;
      },
      rollback: async () => {
        await TeamInvitation.updateOne(
          { _id: invitation._id, status: 'Expired' },
          { $set: { status: 'Pending', respondedAt: invitation.respondedAt } }
        );
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }
}

async function removeCreatedNotifications(keys = []) {
  if (keys.length) await Notification.deleteMany({ dedupeKey: { $in: keys } });
}

async function addTeamNotification(state, input, session) {
  const notification = await createNotification(input, { session });
  if (notification?.$locals?.createdByRequest && state?.notificationKeys) {
    state.notificationKeys.push(notification.dedupeKey);
  }
  return notification;
}

async function notifyRegistrationRoster(registration, {
  notificationType,
  title,
  message,
  actionKey,
  session,
  state
}) {
  const recipientIds = registration.entryType === 'Team'
    ? [...new Set((registration.originalTeamRoster || []).map(({ participant }) => String(participant)))]
    : [String(registration.participant || registration.user)];
  for (const recipientId of recipientIds) {
    await addTeamNotification(state, {
      recipientId,
      notificationType,
      title,
      message,
      dedupeKey: `registration:${registration._id}:${actionKey}:${recipientId}`,
      eventId: registration.event,
      registrationId: registration._id,
      ...(registration.team ? { teamId: registration.team } : {})
    }, session);
  }
}

async function notifyTeamMembers(team, {
  notificationType,
  title,
  message,
  actionKey,
  except = [],
  session,
  state
}) {
  const excluded = new Set(except.map(String));
  const memberships = await activeMemberships(team._id, session);
  const recipients = new Set(memberships.map(({ participant }) => String(participant)));
  recipients.add(String(team.captain));
  for (const recipientId of recipients) {
    if (excluded.has(recipientId)) continue;
    await addTeamNotification(state, {
      recipientId,
      notificationType,
      title,
      message,
      dedupeKey: `team:${team._id}:${actionKey}:${recipientId}`,
      eventId: team.event,
      teamId: team._id
    }, session);
  }
}

function invitationView(invitation) {
  const team = invitation.team && typeof invitation.team === 'object'
    ? {
      _id: invitation.team._id,
      name: invitation.team.name,
      code: invitation.team.code,
      captain: invitation.team.captain && typeof invitation.team.captain === 'object'
        ? { _id: invitation.team.captain._id, name: invitation.team.captain.name }
        : invitation.team.captain
    }
    : null;
  const event = invitation.event && typeof invitation.event === 'object'
    ? {
      _id: invitation.event._id,
      code: invitation.event.code,
      title: invitation.event.title,
      closesAt: invitation.event.closesAt
    }
    : null;
  const recipient = invitation.recipient && typeof invitation.recipient === 'object'
    ? {
      _id: invitation.recipient._id,
      name: invitation.recipient.name,
      email: invitation.recipient.email
    }
    : null;
  return {
    _id: invitation._id,
    status: invitation.status,
    recipientEmail: invitation.recipientEmail,
    createdAt: invitation.createdAt,
    respondedAt: invitation.respondedAt,
    expiresAt: invitation.expiresAt,
    revokedAt: invitation.revokedAt,
    team,
    event,
    recipient
  };
}

async function teamView(team, clock, session) {
  const [event, captain, memberships, registration] = await Promise.all([
    sessionQuery(Event.findById(team.event).select('code title format status opensAt closesAt'), session),
    sessionQuery(User.findById(team.captain).select('name university division role status'), session),
    activeMemberships(team._id, session),
    sessionQuery(Registration.findOne({ team: team._id }).sort({ submittedAt: -1, createdAt: -1 }), session)
  ]);
  const participantIds = memberships.map(({ participant }) => participant);
  if (!participantIds.some((id) => String(id) === String(team.captain))) participantIds.push(team.captain);
  const participants = await sessionQuery(
    User.find({ _id: { $in: participantIds } }).select('name university division role status'),
    session
  );
  const participantById = new Map(participants.map((participant) => [String(participant._id), participant]));
  const members = memberships.map((membership) => {
    const participant = participantById.get(String(membership.participant));
    if (!participant) return null;
    return {
      participantId: participant._id,
      name: participant.name,
      university: participant.university,
      division: participant.division,
      joinedAt: membership.joinedAt,
      isCaptain: String(participant._id) === String(team.captain)
    };
  }).filter(Boolean);
  if (!members.some(({ isCaptain }) => isCaptain) && captain) {
    members.unshift({
      participantId: captain._id,
      name: captain.name,
      university: captain.university,
      division: captain.division,
      joinedAt: team.createdAt,
      isCaptain: true
    });
  }
  members.sort((left, right) => Number(right.isCaptain) - Number(left.isCaptain) ||
    new Date(left.joinedAt) - new Date(right.joinedAt));
  return {
    _id: team._id,
    name: team.name,
    code: team.code,
    status: team.status,
    createdAt: team.createdAt,
    captain: captain ? {
      _id: captain._id,
      name: captain.name,
      university: captain.university,
      division: captain.division
    } : null,
    event: event ? {
      _id: event._id,
      code: event.code,
      title: event.title,
      format: event.format,
      state: eventState(event, clock),
      closesAt: event.closesAt
    } : null,
    members,
    registration: registration ? {
      _id: registration._id,
      eventCodeSnapshot: registration.eventCodeSnapshot || event?.code || null,
      status: registration.status || (registration.registrationStatus === 'Registered' ? 'Confirmed' : 'Withdrawn'),
      submittedAt: registration.submittedAt || registration.registeredAt,
      confirmedAt: registration.confirmedAt
    } : null
  };
}

async function requireTeam(teamId, session) {
  const team = await sessionQuery(Team.findById(parseId(teamId, 'team')), session);
  if (!team) throw new HttpError(404, 'Team not found.');
  return team;
}

async function requireCaptain(team, participantId) {
  if (String(team.captain) !== String(participantId)) {
    throw new HttpError(403, 'Only the team captain may perform this action.');
  }
}

async function requireTeamMember(team, participantId, session) {
  const membership = await findActiveMembership(team.event, participantId, session);
  if (membership && String(membership.team) === String(team._id)) return;
  if (String(team.captain) === String(participantId)) return;
  throw new HttpError(404, 'Team not found.');
}

async function getEventForTeam(team, session) {
  const event = await sessionQuery(Event.findById(team.event), session);
  if (!event) throw new HttpError(404, 'Competition event not found.');
  if (event.format !== 'Competition') throw new HttpError(400, 'Teams can only belong to Competition events.');
  return event;
}

async function assertNoRegistrationOrMembership(eventId, participantId, session) {
  const [registration, membership] = await Promise.all([
    findActiveRegistration(eventId, participantId, session),
    findActiveMembership(eventId, participantId, session)
  ]);
  if (registration) throw new HttpError(409, 'This participant already has an active entry for this Competition.');
  if (membership) throw new HttpError(409, 'A participant cannot join two teams in the same Competition.');
}

function randomTeamCode() {
  return randomBytes(8).toString('hex').toUpperCase();
}

export async function createTeam(participantId, input) {
  const data = schemas.teamCreate.parse(input);
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const event = await Event.findById(data.eventId);
    requireOpenCompetition(event, clock);
    const captain = await requireParticipant(participantId);
    if (!['A', 'B', 'C'].includes(captain.division)) {
      throw new HttpError(400, 'A valid division is required before creating a team.');
    }
    await assertNoRegistrationOrMembership(event._id, captain._id);

    const state = { teamId: null, membershipId: null, expiredInvitations: [], notificationKeys: [] };
    return runAtomicMutation({
      mutate: async (session) => {
        let code;
        do {
          code = randomTeamCode();
        } while (await sessionQuery(Team.exists({ code }), session));
        const team = new Team({
          name: data.name,
          code,
          event: event._id,
          captain: captain._id,
          status: 'Recruiting'
        });
        await team.save(sessionOptions(session));
        state.teamId = team._id;
        const membership = new TeamMembership({
          team: team._id,
          event: event._id,
          participant: captain._id,
          membershipStatus: 'Active',
          joinedAt: new Date()
        });
        await membership.save(sessionOptions(session));
        state.membershipId = membership._id;
        await expirePendingInvitations({
          event: event._id,
          recipient: captain._id
        }, clock, session, state);
        return teamView(team, clock, session);
      },
      rollback: async () => {
        if (state.membershipId) await TeamMembership.deleteOne({ _id: state.membershipId });
        if (state.teamId) await Team.deleteOne({ _id: state.teamId });
        await restoreExpiredInvitations(state.expiredInvitations);
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export async function listMyTeams(participantId, eventId) {
  await requireParticipant(participantId);
  const filter = { participant: participantId, membershipStatus: 'Active' };
  if (eventId) {
    filter.event = parseId(eventId, 'event');
  }
  const memberships = await TeamMembership.find(filter).select('team');
  const teamIds = new Set(memberships.map(({ team }) => String(team)));
  const captainFilter = { captain: participantId };
  if (filter.event) captainFilter.event = filter.event;
  const captainTeams = await Team.find(captainFilter).select('_id');
  for (const team of captainTeams) teamIds.add(String(team._id));
  const teams = await Team.find({ _id: { $in: [...teamIds] } }).sort({ createdAt: -1 });
  const festival = await getFestival();
  const clock = festival?.festivalClock || new Date(0);
  return Promise.all(teams.map((team) => teamView(team, clock)));
}

export async function getTeamDetails(teamId, participantId) {
  await requireParticipant(participantId);
  const team = await requireTeam(teamId);
  const [membership, pendingInvitation] = await Promise.all([
    findActiveMembership(team.event, participantId),
    TeamInvitation.exists({ team: team._id, recipient: participantId, status: 'Pending' })
  ]);
  if (String(team.captain) !== String(participantId) &&
      (!membership || String(membership.team) !== String(team._id)) &&
      !pendingInvitation) {
    throw new HttpError(404, 'Team not found.');
  }
  const festival = await getFestival();
  return teamView(team, festival?.festivalClock || new Date(0));
}

export async function listTeamInvitations(teamId, participantId) {
  await requireParticipant(participantId);
  return withFestivalMutationLock(async () => {
    const team = await requireTeam(teamId);
    await requireCaptain(team, participantId);
    const festival = await getFestival();
    const clock = requireClock(festival);
    await expireStaleInvitations({ team: team._id }, clock);
    const invitations = await TeamInvitation.find({ team: team._id, status: 'Pending' })
      .sort({ createdAt: 1 })
      .populate('recipient', 'name email');
    return invitations.map(invitationView);
  }, { waitForLock: true });
}

export async function listReceivedInvitations(participantId, eventId) {
  await requireParticipant(participantId);
  const filter = { recipient: participantId };
  if (eventId) filter.event = parseId(eventId, 'event');
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    await expireStaleInvitations(filter, clock);
    const query = TeamInvitation.find(filter).sort({ createdAt: -1 }).limit(50)
      .populate({
        path: 'team',
        select: 'name code captain',
        populate: { path: 'captain', select: 'name' }
      })
      .populate('event', 'code title closesAt');
    const invitations = await query;
    return invitations.map(invitationView);
  }, { waitForLock: true });
}

export async function createTeamInvitation(teamId, participantId, input) {
  const data = schemas.teamInvitationCreate.parse({
    teamId: String(teamId),
    recipientEmail: input?.recipientEmail
  });
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const team = await requireTeam(data.teamId);
    await requireCaptain(team, participantId);
    const event = await getEventForTeam(team);
    requireOpenCompetition(event, clock);
    if (team.status !== 'Recruiting') throw new HttpError(409, 'This team is locked and cannot receive invitations.');
    const inviter = await requireParticipant(participantId);
    const recipient = await User.findOne({
      email: data.recipientEmail,
      role: 'Participant',
      status: { $in: ['Active', null] }
    }).select('name email university division role status');
    if (!recipient) throw new HttpError(404, 'Active Participant account not found for that email.');
    if (String(recipient._id) === String(inviter._id)) throw new HttpError(400, 'You cannot invite yourself to a team.');
    if (!['A', 'B', 'C'].includes(recipient.division)) {
      throw new HttpError(400, 'The invited participant must have a valid division.');
    }
    await assertNoRegistrationOrMembership(event._id, recipient._id);
    const activeCount = await activeMemberCount(team);
    const outstandingCount = await pendingInvitationCount(team._id, clock);
    if (activeCount + outstandingCount >= TEAM_MAX_MEMBERS) {
      throw new HttpError(409, `The team has no invitation slots available; teams may have at most ${TEAM_MAX_MEMBERS} members.`);
    }
    const outstandingForRecipient = await TeamInvitation.findOne({
      event: event._id,
      recipient: recipient._id,
      status: 'Pending',
      expiresAt: { $gt: clock }
    });
    if (outstandingForRecipient) {
      throw new HttpError(409, 'This participant already has an outstanding invitation for this Competition.');
    }

    const state = { invitationId: null, expiredInvitations: [], notificationKeys: [] };
    return runAtomicMutation({
      mutate: async (session) => {
        await expirePendingInvitations({
          event: event._id,
          recipient: recipient._id,
          expiresAt: { $lte: clock }
        }, clock, session, state);
        const invitation = new TeamInvitation({
          team: team._id,
          event: event._id,
          inviter: inviter._id,
          recipient: recipient._id,
          recipientEmail: recipient.email,
          status: 'Pending',
          expiresAt: event.closesAt
        });
        await invitation.save(sessionOptions(session));
        state.invitationId = invitation._id;
        await addTeamNotification(state, {
          recipientId: recipient._id,
          notificationType: 'TeamInvitation',
          title: 'You received a team invitation',
          message: `${inviter.name} invited you to join ${team.name} for ${event.title}.`,
          dedupeKey: `invitation:${invitation._id}:received`,
          eventId: event._id,
          teamId: team._id,
          invitationId: invitation._id
        }, session);
        return invitationView({
          ...invitation.toObject(),
          team: { _id: team._id, name: team.name, code: team.code, captain: team.captain },
          event: { _id: event._id, code: event.code, title: event.title, closesAt: event.closesAt },
          recipient
        });
      },
      rollback: async () => {
        if (state.invitationId) await TeamInvitation.deleteOne({ _id: state.invitationId });
        await restoreExpiredInvitations(state.expiredInvitations);
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export async function acceptTeamInvitation(invitationId, participantId) {
  const invitationRecordId = parseId(invitationId, 'invitation');
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const invitation = await TeamInvitation.findOne({
      _id: invitationRecordId,
      recipient: participantId
    });
    if (!invitation) throw new HttpError(404, 'Invitation not found.');
    if (invitation.status !== 'Pending') throw new HttpError(409, 'This invitation is no longer pending.');
    const event = await Event.findById(invitation.event);
    if (clock >= invitation.expiresAt || !event || eventState(event, clock) === 'Closed') {
      const respondedAt = new Date();
      const state = { notificationKeys: [] };
      await runAtomicMutation({
        mutate: async (session) => {
          const updated = await sessionQuery(TeamInvitation.findOneAndUpdate(
            { _id: invitation._id, recipient: participantId, status: 'Pending' },
            { $set: { status: 'Expired', respondedAt } },
            { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
          ), session);
          if (!updated) return;
          await addTeamNotification(state, {
            recipientId: participantId,
            notificationType: 'InvitationExpired',
            title: 'Team invitation expired',
            message: 'This team invitation expired before it could be accepted.',
            dedupeKey: `invitation:${invitation._id}:expired`,
            invitationId: invitation._id
          }, session);
        },
        rollback: async () => {
          await TeamInvitation.updateOne(
            { _id: invitation._id, status: 'Expired', respondedAt },
            { $set: { status: 'Pending', respondedAt: invitation.respondedAt } }
          );
          await removeCreatedNotifications(state.notificationKeys);
        }
      });
      throw new HttpError(409, 'This invitation has expired.');
    }
    requireOpenCompetition(event, clock);
    const team = await requireTeam(invitation.team);
    if (String(team.event) !== String(event._id)) throw new HttpError(409, 'Invitation and team Competition do not match.');
    if (team.status !== 'Recruiting') throw new HttpError(409, 'This team is locked and cannot accept members.');
    const participant = await requireParticipant(participantId);
    if (!['A', 'B', 'C'].includes(participant.division)) {
      throw new HttpError(400, 'A valid division is required before joining a team.');
    }
    await assertNoRegistrationOrMembership(event._id, participant._id);
    if (await activeMemberCount(team) >= TEAM_MAX_MEMBERS) {
      throw new HttpError(409, `Teams may have at most ${TEAM_MAX_MEMBERS} members, including the captain.`);
    }

    const state = {
      membershipId: null,
      invitation: {
        id: invitation._id,
        status: invitation.status,
        respondedAt: invitation.respondedAt,
        revokedAt: invitation.revokedAt
      },
      expiredInvitations: [],
      notificationKeys: []
    };
    return runAtomicMutation({
      mutate: async (session) => {
        invitation.status = 'Accepted';
        invitation.respondedAt = new Date();
        await invitation.save(sessionOptions(session));
        const membership = new TeamMembership({
          team: team._id,
          event: event._id,
          participant: participant._id,
          membershipStatus: 'Active',
          joinedAt: new Date()
        });
        await membership.save(sessionOptions(session));
        state.membershipId = membership._id;
        await addTeamNotification(state, {
          recipientId: team.captain,
          notificationType: 'InvitationAccepted',
          title: 'Team invitation accepted',
          message: `${participant.name} accepted the invitation to join ${team.name}.`,
          dedupeKey: `invitation:${invitation._id}:accepted:${team.captain}`,
          eventId: event._id,
          teamId: team._id,
          invitationId: invitation._id
        }, session);
        await notifyTeamMembers(team, {
          notificationType: 'TeamMemberJoined',
          title: 'A participant joined your team',
          message: `${participant.name} joined ${team.name}.`,
          actionKey: `member-joined-${membership._id}`,
          except: [participant._id, team.captain],
          session,
          state
        });
        await expirePendingInvitations({
          event: event._id,
          recipient: participant._id
        }, clock, session, state);
        return teamView(team, clock, session);
      },
      rollback: async () => {
        if (state.membershipId) await TeamMembership.deleteOne({ _id: state.membershipId });
        await TeamInvitation.updateOne(
          { _id: state.invitation.id },
          { $set: {
            status: state.invitation.status,
            respondedAt: state.invitation.respondedAt,
            revokedAt: state.invitation.revokedAt
          } }
        );
        await restoreExpiredInvitations(state.expiredInvitations);
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

async function respondToInvitation(invitationId, participantId, status) {
  const invitationRecordId = parseId(invitationId, 'invitation');
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const invitation = await TeamInvitation.findOne({
      _id: invitationRecordId,
      recipient: participantId
    });
    if (!invitation) throw new HttpError(404, 'Invitation not found.');
    if (invitation.status !== 'Pending') throw new HttpError(409, 'This invitation is no longer pending.');
    const team = await requireTeam(invitation.team);
    const expired = clock >= invitation.expiresAt;
    const nextStatus = expired ? 'Expired' : status;
    const respondedAt = new Date();
    const state = { notificationKeys: [] };
    return runAtomicMutation({
      mutate: async (session) => {
        const updated = await sessionQuery(TeamInvitation.findOneAndUpdate(
          { _id: invitation._id, recipient: participantId, status: 'Pending' },
          { $set: { status: nextStatus, respondedAt } },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) throw new HttpError(409, 'This invitation is no longer pending.');
        if (nextStatus === 'Expired') {
          await addTeamNotification(state, {
            recipientId: participantId,
            notificationType: 'InvitationExpired',
            title: 'Team invitation expired',
            message: `Your invitation for ${team.name} expired before you could respond.`,
            dedupeKey: `invitation:${updated._id}:expired`,
            eventId: updated.event,
            teamId: updated.team,
            invitationId: updated._id
          }, session);
        } else if (nextStatus === 'Declined') {
          await addTeamNotification(state, {
            recipientId: updated.inviter,
            notificationType: 'InvitationDeclined',
            title: 'Team invitation declined',
            message: `Your invitation to join ${team.name} was declined.`,
            dedupeKey: `invitation:${updated._id}:declined:${updated.inviter}`,
            eventId: updated.event,
            teamId: updated.team,
            invitationId: updated._id
          }, session);
        }
        return invitationView(updated);
      },
      rollback: async () => {
        await TeamInvitation.updateOne(
          { _id: invitation._id, status: nextStatus, respondedAt },
          { $set: { status: 'Pending', respondedAt: invitation.respondedAt } }
        );
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export function declineTeamInvitation(invitationId, participantId) {
  return respondToInvitation(invitationId, participantId, 'Declined');
}

export async function revokeTeamInvitation(invitationId, participantId) {
  const invitationRecordId = parseId(invitationId, 'invitation');
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const invitation = await TeamInvitation.findById(invitationRecordId);
    if (!invitation) throw new HttpError(404, 'Invitation not found.');
    const team = await requireTeam(invitation.team);
    await requireCaptain(team, participantId);
    if (invitation.status !== 'Pending') throw new HttpError(409, 'Only pending invitations can be revoked.');
    const expired = clock >= invitation.expiresAt;
    const nextStatus = expired ? 'Expired' : 'Revoked';
    const respondedAt = expired ? new Date() : null;
    const revokedAt = expired ? null : new Date();
    const state = { notificationKeys: [] };
    return runAtomicMutation({
      mutate: async (session) => {
        const updated = await sessionQuery(TeamInvitation.findOneAndUpdate(
          { _id: invitation._id, status: 'Pending' },
          { $set: {
            status: nextStatus,
            respondedAt,
            revokedAt
          } },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) throw new HttpError(409, 'Only pending invitations can be revoked.');
        if (updated.recipient) {
          await addTeamNotification(state, {
            recipientId: updated.recipient,
            notificationType: expired ? 'InvitationExpired' : 'InvitationRevoked',
            title: expired ? 'Team invitation expired' : 'Team invitation revoked',
            message: expired
              ? `Your invitation for ${team.name} expired before it could be revoked.`
              : `Your invitation to join ${team.name} was revoked by the team captain.`,
            dedupeKey: `invitation:${updated._id}:${expired ? 'expired' : 'revoked'}`,
            eventId: updated.event,
            teamId: updated.team,
            invitationId: updated._id
          }, session);
        }
        return invitationView(updated);
      },
      rollback: async () => {
        await TeamInvitation.updateOne(
          { _id: invitation._id, status: nextStatus },
          { $set: {
            status: 'Pending',
            respondedAt: invitation.respondedAt,
            revokedAt: invitation.revokedAt
          } }
        );
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export async function leaveTeam(teamId, participantId) {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const team = await requireTeam(teamId);
    const event = await getEventForTeam(team);
    requireOpenCompetition(event, clock);
    if (team.status !== 'Recruiting') throw new HttpError(409, 'Team membership is locked.');
    if (String(team.captain) === String(participantId)) {
      throw new HttpError(409, 'Transfer captaincy to another accepted member before leaving.');
    }
    const membership = await TeamMembership.findOne({
      team: team._id,
      event: event._id,
      participant: participantId,
      membershipStatus: 'Active'
    });
    if (!membership) throw new HttpError(404, 'Active team membership not found.');
    const leftAt = new Date();
    const state = { notificationKeys: [] };
    return runAtomicMutation({
      mutate: async (session) => {
        const updated = await sessionQuery(TeamMembership.findOneAndUpdate({
          _id: membership._id,
          membershipStatus: 'Active'
        }, {
          $set: { membershipStatus: 'Left', leftAt }
        }, { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }), session);
        if (!updated) throw new HttpError(409, 'This team membership has already ended.');
        await notifyTeamMembers(team, {
          notificationType: 'TeamMemberLeft',
          title: 'A participant left your team',
          message: `${(await User.findById(participantId).select('name'))?.name || 'A participant'} left ${team.name}.`,
          actionKey: `member-left-${membership._id}`,
          except: [participantId],
          session,
          state
        });
        return teamView(team, clock, session);
      },
      rollback: async () => {
        await TeamMembership.updateOne(
          { _id: membership._id, membershipStatus: 'Left', leftAt },
          { $set: { membershipStatus: 'Active', leftAt: membership.leftAt } }
        );
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export async function transferTeamCaptaincy(teamId, participantId, input) {
  const data = schemas.teamTransfer.parse(input);
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const team = await requireTeam(teamId);
    await requireCaptain(team, participantId);
    const event = await getEventForTeam(team);
    requireOpenCompetition(event, clock);
    if (team.status !== 'Recruiting') throw new HttpError(409, 'Captaincy is locked while the team is registered.');
    if (String(data.participantId) === String(participantId)) {
      throw new HttpError(400, 'Choose another accepted team member as captain.');
    }
    const targetMembership = await TeamMembership.findOne({
      team: team._id,
      participant: data.participantId,
      membershipStatus: 'Active'
    });
    if (!targetMembership) throw new HttpError(404, 'The new captain must be an accepted team member.');
    const previousCaptain = team.captain;
    const oldCaptain = await User.findById(previousCaptain).select('name');
    const newCaptain = await User.findById(data.participantId).select('name');
    const state = { notificationKeys: [] };
    return runAtomicMutation({
      mutate: async (session) => {
        const updated = await sessionQuery(Team.findOneAndUpdate(
          { _id: team._id, captain: previousCaptain, status: 'Recruiting' },
          { $set: { captain: data.participantId } },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) throw new HttpError(409, 'The team changed before captaincy could be transferred.');
        await notifyTeamMembers(updated, {
          notificationType: 'CaptaincyTransferred',
          title: 'Team captaincy transferred',
          message: `${oldCaptain?.name || 'The previous captain'} transferred captaincy to ${newCaptain?.name || 'another member'} for ${event.title}.`,
          actionKey: `captain-transferred-${String(previousCaptain)}-${String(data.participantId)}`,
          session,
          state
        });
        return teamView(updated, clock, session);
      },
      rollback: async () => {
        await Team.updateOne(
          { _id: team._id, captain: data.participantId },
          { $set: { captain: previousCaptain } }
        );
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export async function getTeamRegistration(teamId, participantId) {
  const team = await requireTeam(teamId);
  await requireTeamMember(team, participantId);
  const registration = await Registration.findOne({ team: team._id })
    .sort({ submittedAt: -1, createdAt: -1 });
  if (!registration) return { registration: null };
  const event = await Event.findById(team.event).select('code title');
  return {
    registration: {
      _id: registration._id,
      entryType: registration.entryType,
      eventCodeSnapshot: registration.eventCodeSnapshot || event?.code || null,
      status: registration.status || (registration.registrationStatus === 'Registered' ? 'Confirmed' : 'Withdrawn'),
      submittedAt: registration.submittedAt || registration.registeredAt,
      confirmedAt: registration.confirmedAt,
      event: event ? { _id: event._id, code: event.code, title: event.title } : null,
      team: { _id: team._id, name: team.name, code: team.code },
      originalCaptain: registration.originalCaptain,
      originalTeamRoster: registration.originalTeamRoster
    }
  };
}

export async function registerTeam(teamId, participantId) {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const team = await requireTeam(teamId);
    await requireCaptain(team, participantId);
    const event = await getEventForTeam(team);
    requireOpenCompetition(event, clock);
    if (team.status !== 'Recruiting') throw new HttpError(409, 'This team has already been registered or locked.');

    const memberships = await activeMemberships(team._id);
    const memberIds = memberships.map(({ participant }) => participant);
    if (!memberIds.some((id) => String(id) === String(team.captain))) {
      throw new HttpError(409, 'The team captain must have an active team membership.');
    }
    if (memberIds.length < TEAM_MIN_MEMBERS || memberIds.length > TEAM_MAX_MEMBERS) {
      throw new HttpError(409, `Competition registration requires ${TEAM_MIN_MEMBERS}–${TEAM_MAX_MEMBERS} accepted members.`);
    }
    if (new Set(memberIds.map(String)).size !== memberIds.length) {
      throw new HttpError(409, 'The team contains duplicate active memberships.');
    }
    const members = await User.find({
      _id: { $in: memberIds },
      role: 'Participant',
      status: { $in: ['Active', null] }
    }).select('name university division role status');
    if (members.length !== memberIds.length) {
      throw new HttpError(409, 'Every accepted team member must have an active Participant account.');
    }
    if (members.some((member) => !['A', 'B', 'C'].includes(member.division))) {
      throw new HttpError(409, 'Every accepted team member must have a valid division.');
    }
    const conflictingMembership = await TeamMembership.findOne({
      event: event._id,
      team: { $ne: team._id },
      participant: { $in: memberIds },
      membershipStatus: 'Active'
    });
    if (conflictingMembership) {
      throw new HttpError(409, 'Every team member must belong only to this team for the Competition.');
    }
    const existingTeamEntry = await Registration.findOne({
      team: team._id,
      status: { $in: ['Confirmed', 'Waiting List'] }
    });
    if (existingTeamEntry) throw new HttpError(409, 'This team already has an active Competition entry.');
    for (const memberId of memberIds) {
      if (await findActiveRegistration(event._id, memberId)) {
        throw new HttpError(409, 'Every team member must be free of an active entry for this Competition.');
      }
    }

    const [counts, allowances] = await Promise.all([
      getRegistrationCountsForEvent(event._id),
      Promise.all(memberIds.map((memberId) => getConfirmedEntryUsage(memberId)))
    ]);
    const allMembersWithinLimit = allowances.every(({ remaining }) => remaining > 0);
    const status = counts.confirmedCount < event.capacity && allMembersWithinLimit
      ? 'Confirmed'
      : 'Waiting List';
    const memberById = new Map(members.map((member) => [String(member._id), member]));
    const roster = memberIds
      .map((id) => memberById.get(String(id)))
      .sort((left, right) => Number(String(right._id) === String(team.captain)) -
        Number(String(left._id) === String(team.captain)))
      .map((member) => ({
        participant: member._id,
        name: member.name,
        university: member.university,
        division: member.division
      }));
    const captain = memberById.get(String(team.captain));
    const state = {
      registrationId: null,
      previousTeamStatus: team.status,
      expiredInvitations: [],
      notificationKeys: []
    };
    return runAtomicMutation({
      mutate: async (session) => {
        const registration = new Registration({
          user: team.captain,
          event: event._id,
          eventCodeSnapshot: event.code,
          team: team._id,
          entryType: 'Team',
          originalCaptain: team.captain,
          originalTeamRoster: roster,
          divisionSnapshot: captain.division,
          submittedAt: new Date(),
          confirmedAt: status === 'Confirmed' ? new Date() : null,
          status
        });
        await registration.save(sessionOptions(session));
        await ensureInvoice(registration, { session });
        state.registrationId = registration._id;
        team.status = 'Locked';
        await team.save(sessionOptions(session));
        await notifyRegistrationRoster(registration, {
          notificationType: status === 'Confirmed' ? 'TeamRegistrationConfirmed' : 'TeamWaitingListJoined',
          title: status === 'Confirmed' ? 'Competition team registration confirmed' : 'Competition team added to waiting list',
          message: status === 'Confirmed'
            ? `Your team entry for ${event.title} is confirmed.`
            : `Your team entry for ${event.title} is on the waiting list.`,
          actionKey: status === 'Confirmed' ? 'confirmed' : 'waiting',
          session,
          state
        });
        await expirePendingInvitations({ team: team._id }, clock, session, state);
        const updatedCounts = await getRegistrationCountsForEvent(event._id, session);
        return {
          registration: {
            _id: registration._id,
            entryType: registration.entryType,
            eventCodeSnapshot: registration.eventCodeSnapshot,
            status: registration.status,
            submittedAt: registration.submittedAt,
            confirmedAt: registration.confirmedAt,
            originalCaptain: team.captain,
            team: { _id: team._id, name: team.name, code: team.code },
            originalTeamRoster: roster,
            event: { _id: event._id, code: event.code, title: event.title }
          },
          event: {
            _id: event._id,
            code: event.code,
            title: event.title,
            capacity: event.capacity,
            confirmedRegistrationCount: updatedCounts.confirmedCount,
            availableSeats: Number(event.capacity) - updatedCounts.confirmedCount,
            waitingListSize: updatedCounts.waitingListCount,
            closesAt: event.closesAt,
            state: eventState(event, clock)
          },
          team: { _id: team._id, name: team.name, code: team.code, status: team.status },
          message: status === 'Confirmed'
            ? 'The Competition team is confirmed.'
            : 'The Competition team has joined the waiting list; its members are not charged allowance until confirmed.'
        };
      },
      rollback: async () => {
        if (state.registrationId) await Registration.deleteOne({ _id: state.registrationId });
        if (state.previousTeamStatus) {
          await Team.updateOne({ _id: team._id }, { $set: { status: state.previousTeamStatus } });
        }
        await restoreExpiredInvitations(state.expiredInvitations);
        await removeCreatedNotifications(state.notificationKeys);
      }
    });
  }, { waitForLock: true });
}

export async function withdrawTeamRegistration(teamId, participantId) {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireClock(festival);
    const team = await requireTeam(teamId);
    await requireCaptain(team, participantId);
    const event = await getEventForTeam(team);
    if (clock >= event.closesAt) {
      throw new HttpError(409, 'Team registration can no longer be withdrawn because registration has closed.');
    }
    const registration = await Registration.findOne({
      team: team._id,
      status: { $in: ['Confirmed', 'Waiting List'] },
      activeEntry: true
    });
    if (!registration) throw new HttpError(404, 'This team has no active Competition registration.');

    const withdrawnAt = new Date();
    const state = {
      previousTeamStatus: team.status,
      notificationKeys: []
    };
    const updatedRegistration = await runAtomicMutation({
      mutate: async (session) => {
        const updated = await sessionQuery(Registration.findOneAndUpdate(
          { _id: registration._id, status: { $in: ['Confirmed', 'Waiting List'] }, activeEntry: true },
          {
            $set: {
              status: 'Withdrawn',
              activeEntry: false,
              withdrawnAt,
              withdrawnBy: participantId,
              withdrawalReason: 'Withdrawn by the team captain.',
              registrationStatus: 'Cancelled',
              cancelledAt: withdrawnAt
            }
          },
          { returnDocument: 'after', runValidators: true, ...sessionOptions(session) }
        ), session);
        if (!updated) throw new HttpError(409, 'This team registration has already been withdrawn.');
        team.status = 'Recruiting';
        await team.save(sessionOptions(session));
        await notifyRegistrationRoster(updated, {
          notificationType: 'TeamWithdrawal',
          title: 'Competition team registration withdrawn',
          message: `The team entry for ${event.title} was withdrawn by its captain.`,
          actionKey: 'team-withdrawn',
          session,
          state
        });
        return updated;
      },
      rollback: async () => {
        await Registration.updateOne(
          { _id: registration._id, status: 'Withdrawn', withdrawnAt },
          { $set: {
            status: registration.status,
            activeEntry: registration.activeEntry,
            withdrawnAt: registration.withdrawnAt,
            withdrawnBy: registration.withdrawnBy,
            withdrawalReason: registration.withdrawalReason,
            registrationStatus: registration.registrationStatus,
            cancelledAt: registration.cancelledAt
          } }
        );
        await Team.updateOne({ _id: team._id }, { $set: { status: state.previousTeamStatus } });
        await removeCreatedNotifications(state.notificationKeys);
      }
    });

    let promoted = [];
    let promotionPending = false;
    try {
      promoted = await promoteEventWaitlistLocked(event, clock);
    } catch (error) {
      promotionPending = true;
      console.error('Waitlist promotion after team withdrawal failed; retry during lifecycle processing.', {
        eventId: String(event._id),
        errorName: error?.name || 'Error'
      });
    }
    const counts = await getRegistrationCountsForEvent(event._id);
    return {
      registration: {
        _id: updatedRegistration._id,
        status: updatedRegistration.status,
        withdrawnAt: updatedRegistration.withdrawnAt,
        withdrawalReason: updatedRegistration.withdrawalReason
      },
      team: { _id: team._id, name: team.name, status: team.status },
      event: {
        _id: event._id,
        capacity: event.capacity,
        confirmedRegistrationCount: counts.confirmedCount,
        availableSeats: Math.max(0, event.capacity - counts.confirmedCount),
        waitingListSize: counts.waitingListCount
      },
      promotedCount: promoted.length,
      promotionPending,
      message: promotionPending
        ? 'The team registration was withdrawn. Waiting-list promotion is pending and will be retried.'
        : 'The team registration was withdrawn and the team is unlocked.'
    };
  }, { waitForLock: true });
}
