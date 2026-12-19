import Event from '../models/Event.js';
import Team from '../models/Team.js';
import TeamMembership from '../models/TeamMembership.js';
import User from '../models/User.js';
import HttpError from '../utils/HttpError.js';
import { TEAM_MAX_MEMBERS } from '../utils/registrationRules.js';
import { schemas } from '../utils/validationSchemas.js';

function inSession(query, session) {
  return session ? query.session(session) : query;
}

async function activeTeamSize(team, session) {
  const [activeCount, captainMembership] = await Promise.all([
    inSession(TeamMembership.countDocuments({ team: team._id, membershipStatus: 'Active' }), session),
    inSession(TeamMembership.exists({
      team: team._id,
      participant: team.captain,
      membershipStatus: 'Active'
    }), session)
  ]);
  return activeCount + (captainMembership ? 0 : 1);
}

export async function requireParticipant(participantId, session) {
  const participantRecordId = schemas.recordId.parse(String(participantId));
  const participant = await inSession(
    User.findOne({
      _id: participantRecordId,
      role: 'Participant',
      status: { $in: ['Active', null] }
    }).select('name email university division role status'),
    session
  );
  if (!participant) throw new HttpError(404, 'Active Participant account not found.');
  return participant;
}

export async function requireCompetitionEvent(eventId, session) {
  const eventRecordId = schemas.recordId.parse(String(eventId));
  const event = await inSession(Event.findById(eventRecordId), session);
  if (!event) throw new HttpError(404, 'Competition event not found.');
  if (event.format !== 'Competition') throw new HttpError(400, 'Teams can only belong to Competition events.');
  return event;
}

export async function validateTeamRoster({ eventId, actorId, participantIds }, session) {
  const roster = schemas.teamRoster.parse({ captainId: String(actorId), participantIds: participantIds.map(String) });
  const event = await requireCompetitionEvent(eventId, session);
  const participants = await inSession(User.find({
    _id: { $in: roster.participantIds },
    role: 'Participant',
    status: { $in: ['Active', null] }
  }).select('name email university division role status'), session);
  if (participants.length !== roster.participantIds.length) {
    throw new HttpError(400, 'Every team member must be an active Participant account.');
  }
  if (participants.some((participant) => !['A', 'B', 'C'].includes(participant.division))) {
    throw new HttpError(400, 'Every team member must have a valid division.');
  }

  const existingMembership = await inSession(TeamMembership.findOne({
    event: event._id,
    participant: { $in: roster.participantIds },
    membershipStatus: 'Active'
  }), session);
  if (existingMembership) {
    throw new HttpError(409, 'A participant cannot join two teams in the same Competition.');
  }
  return { event, participants };
}

export async function validateTeamMembership({ teamId, eventId, participantId }, session) {
  const event = await requireCompetitionEvent(eventId, session);
  const [team, participant] = await Promise.all([
    requireTeamForEvent(teamId, event._id, session),
    requireParticipant(participantId, session)
  ]);
  if (team.status !== 'Recruiting') {
    throw new HttpError(409, 'Team membership cannot change while the team is locked or disbanded.');
  }

  const [teamSize, existingMembership] = await Promise.all([
    activeTeamSize(team, session),
    inSession(TeamMembership.findOne({
      event: event._id,
      participant: participant._id,
      membershipStatus: 'Active'
    }), session)
  ]);
  if (teamSize >= TEAM_MAX_MEMBERS) {
    throw new HttpError(409, `Teams may have at most ${TEAM_MAX_MEMBERS} members, including the captain.`);
  }
  if (existingMembership) {
    throw new HttpError(409, 'A participant cannot join two teams in the same Competition.');
  }
  return { event, team, participant };
}

export async function validateTeamInvitation({ teamId, eventId, inviterId, recipientEmail }, session) {
  const input = schemas.teamInvitationCreate.parse({ teamId: String(teamId), recipientEmail });
  const event = await requireCompetitionEvent(eventId, session);
  const team = await requireTeamForEvent(input.teamId, event._id, session);
  if (team.status !== 'Recruiting') {
    throw new HttpError(409, 'Invitations cannot be sent while the team is locked or disbanded.');
  }

  const inviter = await requireParticipant(inviterId, session);
  const inviterIsMember = String(team.captain) === String(inviter._id)
    || await inSession(TeamMembership.exists({
      team: team._id,
      participant: inviter._id,
      membershipStatus: 'Active'
    }), session);
  if (!inviterIsMember) throw new HttpError(403, 'Only current team members may invite participants.');

  if (await activeTeamSize(team, session) >= TEAM_MAX_MEMBERS) {
    throw new HttpError(409, `Teams may have at most ${TEAM_MAX_MEMBERS} members, including the captain.`);
  }

  const account = await inSession(User.findOne({ email: input.recipientEmail }), session);
  if (account && (account.role !== 'Participant' || (account.status && account.status !== 'Active'))) {
    throw new HttpError(400, 'Invitations may only be sent to active Participant accounts.');
  }
  const recipient = account || null;
  if (recipient && String(recipient._id) === String(inviter._id)) {
    throw new HttpError(400, 'You cannot invite yourself to a team.');
  }
  if (recipient) {
    const membership = await inSession(TeamMembership.findOne({
      event: event._id,
      participant: recipient._id,
      membershipStatus: 'Active'
    }), session);
    if (membership) throw new HttpError(409, 'The invited participant already belongs to a team in this Competition.');
  }
  return { event, team, inviter, recipient, recipientEmail: input.recipientEmail };
}

export async function requireTeamForEvent(teamId, eventId, session) {
  const teamRecordId = schemas.recordId.parse(String(teamId));
  const eventRecordId = schemas.recordId.parse(String(eventId));
  const team = await inSession(Team.findOne({ _id: teamRecordId, event: eventRecordId }), session);
  if (!team) throw new HttpError(404, 'Team does not belong to this Competition.');
  return team;
}

export async function validateRegistrationEntry({ eventId, entryType, participantId, teamId }, session) {
  const input = schemas.registrationEntryCreate.parse({
    eventId: String(eventId),
    entryType,
    ...(teamId ? { teamId: String(teamId) } : {})
  });
  if (input.entryType === 'Individual') {
    const event = await inSession(Event.findById(input.eventId), session);
    if (!event) throw new HttpError(404, 'Event not found.');
    if (event.format !== 'Workshop') {
      throw new HttpError(400, 'Individual entries are only allowed for Workshop events.');
    }
    const participant = await requireParticipant(participantId, session);
    if (!['A', 'B', 'C'].includes(participant.division)) {
      throw new HttpError(400, 'A valid division is required before registering.');
    }
    return { event, participant, team: null };
  }

  const event = await requireCompetitionEvent(input.eventId, session);
  const team = await requireTeamForEvent(input.teamId, event._id, session);
  return { event, participant: null, team };
}
