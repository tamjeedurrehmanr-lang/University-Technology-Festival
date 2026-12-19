import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../src/app.js';
import { config } from '../src/config/env.js';
import Event from '../src/models/Event.js';
import Festival from '../src/models/Festival.js';
import OrganizerLock from '../src/models/OrganizerLock.js';
import Registration from '../src/models/Registration.js';
import Team from '../src/models/Team.js';
import TeamInvitation from '../src/models/TeamInvitation.js';
import TeamMembership from '../src/models/TeamMembership.js';
import User from '../src/models/User.js';
import { getConfirmedEntryUsage } from '../src/services/registrationStatsService.js';

const password = 'team-integration-password';
const opening = new Date('2031-03-16T04:00:00.000Z');
const closing = new Date('2031-03-16T06:00:00.000Z');

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_team_test_${randomUUID().replace(/-/g, '')}`;
  return uri.toString();
}

async function createContext(t) {
  await mongoose.connect(isolatedTestUri(process.env.MONGODB_TEST_URI));
  let server;
  t.after(async () => {
    if (server) {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  await Promise.all([
    Event.init(),
    Festival.init(),
    OrganizerLock.init(),
    Registration.init(),
    Team.init(),
    TeamInvitation.init(),
    TeamMembership.init(),
    User.init()
  ]);
  await Festival.create({
    profileId: 'UTF-TEAM-2031',
    title: 'Team Test Festival',
    startDate: '2031-03-15',
    festivalClock: opening,
    openingTime: '09:00',
    closingTime: '21:00',
    datesLocked: true
  });
  const passwordHash = await bcrypt.hash(password, 4);
  const accounts = {};
  for (let index = 1; index <= 8; index += 1) {
    const key = `participant${index}`;
    accounts[key] = await User.create({
      name: `Participant ${index}`,
      email: `${key}@team-test.invalid`,
      password: passwordHash,
      role: 'Participant',
      university: `University ${index}`,
      division: ['A', 'B', 'C'][index % 3]
    });
  }
  accounts.organizer = await User.create({
    name: 'Team Test Organizer',
    email: 'organizer@team-test.invalid',
    password: passwordHash,
    role: 'Organizer'
  });
  accounts.admin = await User.create({
    name: 'Team Test Admin',
    email: 'admin@team-test.invalid',
    password: passwordHash,
    role: 'Admin'
  });

  server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const request = async (path, { token, method = 'GET', body } = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, json: await response.json() };
  };
  const login = async (account) => jwt.sign({ sub: account.id }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn
  });
  return { accounts, request, login };
}

async function createEvent(organizer, { code, capacity = 4, format = 'Competition', status = 'published' }) {
  return Event.create({
    code,
    title: `Team Event ${code}`,
    description: 'Disposable team registration test fixture.',
    format,
    capacity,
    registeredCount: 0,
    fee: 0,
    opensAt: opening,
    closesAt: closing,
    organizer,
    status
  });
}

async function createTeam(request, token, event, name = 'Test Team') {
  const result = await request('/teams', {
    token,
    method: 'POST',
    body: { name, eventId: String(event._id) }
  });
  assert.equal(result.status, 201, result.json.message);
  return result.json.team;
}

async function invite(request, token, teamId, recipient) {
  return request(`/teams/${teamId}/invitations`, {
    token,
    method: 'POST',
    body: { recipientEmail: recipient.email }
  });
}

async function inviteAndAccept(request, captainToken, recipientToken, teamId, recipient) {
  const created = await invite(request, captainToken, teamId, recipient);
  assert.equal(created.status, 201, created.json.message);
  const accepted = await request(`/team-invitations/${created.json.invitation._id}/accept`, {
    token: recipientToken,
    method: 'POST'
  });
  assert.equal(accepted.status, 200, accepted.json.message);
  return { invitation: created.json.invitation, team: accepted.json.team };
}

test('team creation, invitation authorization, acceptance, and invitation expiry work', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const tokens = {};
  for (let index = 1; index <= 7; index += 1) tokens[index] = await login(accounts[`participant${index}`]);
  const adminToken = await login(accounts.admin);
  const competition = await createEvent(accounts.organizer, { code: 'TEAMFLOW1' });
  const otherCompetition = await createEvent(accounts.organizer, { code: 'TEAMFLOW2' });
  const draft = await createEvent(accounts.organizer, { code: 'TEAMFLOW3', status: 'draft' });
  const workshop = await createEvent(accounts.organizer, { code: 'TEAMFLOW4', format: 'Workshop' });
  assert.equal((await request('/teams', {
    token: tokens[1],
    method: 'POST',
    body: { name: 'Wrong Format Team', eventId: String(workshop._id) }
  })).status, 400);
  assert.equal((await request('/teams', {
    token: tokens[1],
    method: 'POST',
    body: { name: 'Bad\u0000Team', eventId: String(competition._id) }
  })).status, 400);
  assert.equal((await request('/teams', {
    token: tokens[1],
    method: 'POST',
    body: { name: 'Draft Team', eventId: String(draft._id) }
  })).status, 404);
  assert.equal((await request('/teams', {
    token: adminToken,
    method: 'POST',
    body: { name: 'Admin Team', eventId: String(competition._id) }
  })).status, 403);
  const inactiveToken = await login(accounts.participant8);
  await User.updateOne({ _id: accounts.participant8._id }, { $set: { status: 'Suspended' } });
  assert.equal((await request('/teams', {
    token: inactiveToken,
    method: 'POST',
    body: { name: 'Inactive Team', eventId: String(competition._id) }
  })).status, 403);
  const team = await createTeam(request, tokens[1], competition, '  Alpha   Build Team ');
  assert.equal(team.name, 'Alpha Build Team');
  assert.match(team.code, /^[A-F0-9]{16}$/);
  assert.equal(String(team.captain._id), String(accounts.participant1._id));
  assert.equal(team.members.length, 1);
  assert.equal(team.members[0].isCaptain, true);

  const otherTeam = await createTeam(request, tokens[3], otherCompetition, 'Other Team');
  assert.notEqual(team.code, otherTeam.code);
  const invitation = await invite(request, tokens[1], team._id, accounts.participant2);
  assert.equal(invitation.status, 201);
  assert.equal(invitation.json.invitation.status, 'Pending');
  assert.equal(new Date(invitation.json.invitation.expiresAt).getTime(), closing.getTime());
  assert.equal(await Registration.countDocuments({ event: competition._id }), 0);
  const captainInvitations = await request(`/teams/${team._id}/invitations`, { token: tokens[1] });
  assert.equal(captainInvitations.status, 200);
  assert.equal(captainInvitations.json.invitations.length, 1);
  assert.equal(captainInvitations.json.invitations[0].recipient.email, accounts.participant2.email);
  assert.equal((await invite(request, tokens[1], team._id, accounts.participant2)).status, 409);

  assert.equal((await invite(request, tokens[2], team._id, accounts.participant4)).status, 403);
  assert.equal((await request(`/teams/${team._id}/invitations`, { token: tokens[2] })).status, 403);
  assert.equal((await request(`/team-invitations/${invitation.json.invitation._id}`, {
    token: tokens[2],
    method: 'DELETE'
  })).status, 403);
  assert.equal((await request(`/team-invitations/${invitation.json.invitation._id}/accept`, {
    token: tokens[3],
    method: 'POST'
  })).status, 404);
  assert.equal((await request(`/team-invitations/${invitation.json.invitation._id}/decline`, {
    token: tokens[3],
    method: 'POST'
  })).status, 404);
  assert.equal((await TeamInvitation.findById(invitation.json.invitation._id)).status, 'Pending');
  const received = await request('/team-invitations/received', { token: tokens[2] });
  assert.equal(received.json.invitations.length, 1);
  assert.equal(received.json.invitations[0].team.name, team.name);
  const declined = await request(`/team-invitations/${invitation.json.invitation._id}/decline`, {
    token: tokens[2],
    method: 'POST'
  });
  assert.equal(declined.status, 200);
  assert.equal(declined.json.invitation.status, 'Declined');

  const accepted = await inviteAndAccept(request, tokens[1], tokens[2], team._id, accounts.participant2);
  assert.equal(accepted.team.members.length, 2);
  assert.equal(String(accepted.team.members[0].participantId), String(accounts.participant1._id));
  assert.equal(
    (await TeamInvitation.findById(accepted.invitation._id)).status,
    'Accepted'
  );
  assert.equal((await invite(request, tokens[3], otherTeam._id, accounts.participant2)).status, 201);
  const crossCompetitionInvite = await TeamInvitation.findOne({
    event: otherCompetition._id,
    recipient: accounts.participant2._id,
    status: 'Pending'
  });
  const joinedOtherCompetition = await request(`/team-invitations/${crossCompetitionInvite.id}/accept`, {
    token: tokens[2],
    method: 'POST'
  });
  assert.equal(joinedOtherCompetition.status, 200);

  const sameCompetitionTeam = await createTeam(request, tokens[4], competition, 'New Competition Team');
  assert.equal((await invite(request, tokens[4], sameCompetitionTeam._id, accounts.participant2)).status, 409);
  const invalidRecipient = await invite(request, tokens[4], sameCompetitionTeam._id, {
    email: 'not-registered@team-test.invalid'
  });
  assert.equal(invalidRecipient.status, 404);
  assert.equal((await invite(request, tokens[4], sameCompetitionTeam._id, accounts.participant8)).status, 404);
  assert.equal(await TeamInvitation.countDocuments({ team: sameCompetitionTeam._id }), 0);

  const revokable = await invite(request, tokens[4], sameCompetitionTeam._id, accounts.participant7);
  assert.equal(revokable.status, 201);
  const alternateInviteTeam = await createTeam(request, tokens[6], competition, 'Alternate Invite Team');
  assert.equal((await invite(request, tokens[6], alternateInviteTeam._id, accounts.participant7)).status, 409);
  const revoked = await request(`/team-invitations/${revokable.json.invitation._id}`, {
    token: tokens[4],
    method: 'DELETE'
  });
  assert.equal(revoked.status, 200);
  assert.equal(revoked.json.invitation.status, 'Revoked');

  const expiringInvitation = await invite(request, tokens[1], team._id, accounts.participant5);
  assert.equal(expiringInvitation.status, 201);
  const recipientCreatesTeam = await createTeam(request, tokens[5], competition, 'Own Team');
  assert.ok(recipientCreatesTeam);
  assert.equal(
    (await TeamInvitation.findById(expiringInvitation.json.invitation._id)).status,
    'Expired'
  );
  const myTeams = await request(`/teams?eventId=${competition._id}`, { token: tokens[5] });
  assert.equal(myTeams.status, 200);
  assert.ok(myTeams.json.teams.some(({ _id }) => String(_id) === String(recipientCreatesTeam._id)));
});

test('captaincy transfer is required before captain leave and memberships retain history', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const captainToken = await login(accounts.participant1);
  const memberToken = await login(accounts.participant2);
  const event = await createEvent(accounts.organizer, { code: 'TEAMCAP1' });
  const team = await createTeam(request, captainToken, event, 'Captain Transfer Team');
  assert.equal((await request(`/teams/${team._id}/register`, {
    token: captainToken,
    method: 'POST'
  })).status, 409);
  await inviteAndAccept(request, captainToken, memberToken, team._id, accounts.participant2);

  assert.equal((await request(`/teams/${team._id}/leave`, {
    token: captainToken,
    method: 'POST'
  })).status, 409);
  const transferred = await request(`/teams/${team._id}/captain`, {
    token: captainToken,
    method: 'PATCH',
    body: { participantId: String(accounts.participant2._id) }
  });
  assert.equal(transferred.status, 200);
  assert.equal(String(transferred.json.team.captain._id), String(accounts.participant2._id));
  assert.equal((await request(`/teams/${team._id}/leave`, {
    token: captainToken,
    method: 'POST'
  })).status, 200);

  const captainMembership = await TeamMembership.findOne({
    team: team._id,
    participant: accounts.participant1._id
  });
  assert.equal(captainMembership.membershipStatus, 'Left');
  assert.ok(captainMembership.leftAt);
  assert.equal(await TeamMembership.countDocuments({ team: team._id, membershipStatus: 'Active' }), 1);
  assert.equal((await request(`/teams/${team._id}/register`, {
    token: memberToken,
    method: 'POST'
  })).status, 409);
  assert.equal(await Registration.countDocuments({ team: team._id }), 0);
});

test('team registration snapshots all members, consumes one seat, and locks roster changes', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const captainToken = await login(accounts.participant1);
  const memberToken = await login(accounts.participant2);
  const event = await createEvent(accounts.organizer, { code: 'TEAMREG1', capacity: 1 });
  const team = await createTeam(request, captainToken, event, 'Two Member Team');
  await inviteAndAccept(request, captainToken, memberToken, team._id, accounts.participant2);

  assert.equal((await request(`/teams/${team._id}/register`, {
    token: memberToken,
    method: 'POST'
  })).status, 403);
  assert.equal(await Registration.countDocuments({ event: event._id }), 0);
  const submitted = await request(`/teams/${team._id}/register`, {
    token: captainToken,
    method: 'POST'
  });
  assert.equal(submitted.status, 201, submitted.json.message);
  assert.equal(submitted.json.registration.status, 'Confirmed');
  assert.equal(submitted.json.event.confirmedRegistrationCount, 1);
  assert.equal(submitted.json.event.availableSeats, 0);
  assert.equal(await Registration.countDocuments({ event: event._id, status: 'Confirmed' }), 1);
  assert.equal(submitted.json.registration.originalTeamRoster.length, 2);
  assert.equal(String(submitted.json.registration.originalCaptain), String(accounts.participant1._id));

  const persistedEntry = await Registration.findById(submitted.json.registration._id);
  assert.equal(String(persistedEntry.team), String(team._id));
  assert.equal(persistedEntry.eventCodeSnapshot, event.code);
  assert.equal(String(persistedEntry.originalCaptain), String(accounts.participant1._id));
  assert.equal(persistedEntry.originalTeamRoster.length, 2);
  assert.equal((await getConfirmedEntryUsage(accounts.participant1._id)).confirmedCount, 1);
  assert.equal((await getConfirmedEntryUsage(accounts.participant2._id)).confirmedCount, 1);
  const myRegistrations = await request('/users/my-registrations', { token: memberToken });
  assert.equal(myRegistrations.status, 200);
  assert.equal(myRegistrations.json.registrations.length, 1);
  assert.equal(myRegistrations.json.registrations[0].entryType, 'Team');
  assert.equal(myRegistrations.json.registrations[0].status, 'Confirmed');

  const lockedTeam = await request(`/teams/${team._id}`, { token: memberToken });
  assert.equal(lockedTeam.json.team.status, 'Locked');
  assert.equal(lockedTeam.json.team.registration.status, 'Confirmed');
  assert.equal('password' in lockedTeam.json.team.members[0], false);
  const registrationStatus = await request(`/teams/${team._id}/registration`, { token: memberToken });
  assert.equal(registrationStatus.status, 200);
  assert.equal(registrationStatus.json.registration.status, 'Confirmed');
  assert.equal(registrationStatus.json.registration.eventCodeSnapshot, event.code);
  assert.equal((await invite(request, captainToken, team._id, accounts.participant3)).status, 409);
  assert.equal((await request(`/teams/${team._id}/leave`, {
    token: memberToken,
    method: 'POST'
  })).status, 409);
  assert.equal((await request(`/teams/${team._id}/captain`, {
    token: captainToken,
    method: 'PATCH',
    body: { participantId: String(accounts.participant2._id) }
  })).status, 409);
  assert.equal((await request(`/teams/${team._id}/register`, {
    token: captainToken,
    method: 'POST'
  })).status, 409);
  assert.equal((await TeamMembership.find({ team: team._id, membershipStatus: 'Active' })).length, 2);
  assert.equal(await Registration.countDocuments({ event: event._id }), 1);
});

test('four-member teams waitlist atomically when a member reached the allowance', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const tokens = {};
  for (let index = 1; index <= 8; index += 1) tokens[index] = await login(accounts[`participant${index}`]);
  const competition = await createEvent(accounts.organizer, { code: 'TEAMWAIT1', capacity: 2 });
  const firstTeam = await createTeam(request, tokens[1], competition, 'First Team');
  await inviteAndAccept(request, tokens[1], tokens[2], firstTeam._id, accounts.participant2);
  const firstRegistration = await request(`/teams/${firstTeam._id}/register`, {
    token: tokens[1],
    method: 'POST'
  });
  assert.equal(firstRegistration.status, 201);
  assert.equal(firstRegistration.json.registration.status, 'Confirmed');

  const secondTeam = await createTeam(request, tokens[3], competition, 'Four Member Team');
  await inviteAndAccept(request, tokens[3], tokens[4], secondTeam._id, accounts.participant4);
  await inviteAndAccept(request, tokens[3], tokens[5], secondTeam._id, accounts.participant5);
  await inviteAndAccept(request, tokens[3], tokens[6], secondTeam._id, accounts.participant6);
  const workshopEvents = [];
  for (let number = 1; number <= 3; number += 1) {
    const workshop = await createEvent(accounts.organizer, {
      code: `TEAMWS0${number}`,
      format: 'Workshop',
      capacity: 10
    });
    workshopEvents.push(workshop);
    await Registration.create({
      user: accounts.participant5,
      participant: accounts.participant5,
      event: workshop,
      entryType: 'Individual',
      divisionSnapshot: accounts.participant5.division,
      submittedAt: opening,
      confirmedAt: opening,
      registrationStatus: 'Registered',
      registeredAt: opening,
      status: 'Confirmed'
    });
  }
  assert.equal((await getConfirmedEntryUsage(accounts.participant5._id)).confirmedCount, 3);

  const waitlisted = await request(`/teams/${secondTeam._id}/register`, {
    token: tokens[3],
    method: 'POST'
  });
  assert.equal(waitlisted.status, 201);
  assert.equal(waitlisted.json.registration.status, 'Waiting List');
  assert.equal(waitlisted.json.event.confirmedRegistrationCount, 1);
  assert.equal(waitlisted.json.event.availableSeats, 1);
  assert.equal(waitlisted.json.event.waitingListSize, 1);
  assert.equal(await Registration.countDocuments({ event: competition._id, status: 'Confirmed' }), 1);
  assert.equal(await Registration.countDocuments({ event: competition._id, status: 'Waiting List' }), 1);
  assert.equal((await getConfirmedEntryUsage(accounts.participant3._id)).confirmedCount, 0);
  assert.equal((await getConfirmedEntryUsage(accounts.participant4._id)).confirmedCount, 0);
  assert.equal((await getConfirmedEntryUsage(accounts.participant5._id)).confirmedCount, 3);
  assert.equal((await getConfirmedEntryUsage(accounts.participant6._id)).confirmedCount, 0);
  assert.equal((await request(`/teams/${secondTeam._id}`, { token: tokens[4] })).json.team.status, 'Locked');
  assert.equal((await Registration.findById(waitlisted.json.registration._id)).originalTeamRoster.length, 4);
  assert.equal((await invite(request, tokens[3], secondTeam._id, accounts.participant7)).status, 409);
  assert.equal((await request(`/teams/${secondTeam._id}/leave`, {
    token: tokens[4],
    method: 'POST'
  })).status, 409);
  assert.equal((await request(`/teams/${secondTeam._id}/captain`, {
    token: tokens[3],
    method: 'PATCH',
    body: { participantId: String(accounts.participant4._id) }
  })).status, 409);
  assert.equal(await TeamMembership.countDocuments({
    event: competition._id,
    membershipStatus: 'Active'
  }), 6);
  assert.equal(workshopEvents.length, 3);

  const secondCompetition = await createEvent(accounts.organizer, { code: 'TEAMFOUR1', capacity: 1 });
  const fourMemberTeam = await createTeam(request, tokens[7], secondCompetition, 'Four Member Confirmed Team');
  await inviteAndAccept(request, tokens[7], tokens[8], fourMemberTeam._id, accounts.participant8);
  await inviteAndAccept(request, tokens[7], tokens[1], fourMemberTeam._id, accounts.participant1);
  await inviteAndAccept(request, tokens[7], tokens[2], fourMemberTeam._id, accounts.participant2);
  const confirmedFourMemberEntry = await request(`/teams/${fourMemberTeam._id}/register`, {
    token: tokens[7],
    method: 'POST'
  });
  assert.equal(confirmedFourMemberEntry.status, 201);
  assert.equal(confirmedFourMemberEntry.json.registration.status, 'Confirmed');
  assert.equal(confirmedFourMemberEntry.json.registration.originalTeamRoster.length, 4);
  assert.equal(confirmedFourMemberEntry.json.event.confirmedRegistrationCount, 1);
  assert.equal(confirmedFourMemberEntry.json.event.availableSeats, 0);
  assert.equal((await getConfirmedEntryUsage(accounts.participant1._id)).confirmedCount, 2);
  assert.equal((await getConfirmedEntryUsage(accounts.participant2._id)).confirmedCount, 2);
});

test('concurrent invitations cannot reserve more roster slots than the team allows', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const tokens = {};
  for (let index = 1; index <= 8; index += 1) tokens[index] = await login(accounts[`participant${index}`]);
  const event = await createEvent(accounts.organizer, { code: 'TEAMINV1', capacity: 1 });
  const team = await createTeam(request, tokens[1], event, 'Invitation Capacity Team');
  await inviteAndAccept(request, tokens[1], tokens[2], team._id, accounts.participant2);
  await inviteAndAccept(request, tokens[1], tokens[3], team._id, accounts.participant3);
  const results = await Promise.all([
    invite(request, tokens[1], team._id, accounts.participant4),
    invite(request, tokens[1], team._id, accounts.participant5)
  ]);
  assert.equal(results.filter(({ status }) => status === 201).length, 1);
  assert.equal(results.filter(({ status }) => status === 409).length, 1);
  assert.equal(await TeamMembership.countDocuments({ team: team._id, membershipStatus: 'Active' }), 3);
  assert.equal(await TeamInvitation.countDocuments({ team: team._id, status: 'Pending' }), 1);
  assert.equal(await Registration.countDocuments({ event: event._id }), 0);

  const acceptEvent = await createEvent(accounts.organizer, { code: 'TEAMACC1', capacity: 1 });
  const acceptTeam = await createTeam(request, tokens[6], acceptEvent, 'Concurrent Accept Team');
  await inviteAndAccept(request, tokens[6], tokens[7], acceptTeam._id, accounts.participant7);
  const lastSlotInvites = await Promise.all([
    invite(request, tokens[6], acceptTeam._id, accounts.participant1),
    invite(request, tokens[6], acceptTeam._id, accounts.participant2)
  ]);
  assert.ok(lastSlotInvites.every(({ status }) => status === 201));
  const acceptResults = await Promise.all(lastSlotInvites.map(({ json }, index) =>
    request(`/team-invitations/${json.invitation._id}/accept`, {
      token: tokens[index + 1],
      method: 'POST'
    })
  ));
  assert.ok(acceptResults.every(({ status }) => status === 200));
  assert.equal(await TeamMembership.countDocuments({
    team: acceptTeam._id,
    membershipStatus: 'Active'
  }), 4);
  assert.equal((await invite(request, tokens[6], acceptTeam._id, accounts.participant3)).status, 409);
});

test("accepting an invitation expires the recipient's other pending Competition invitation", {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const tokens = {};
  for (let index = 1; index <= 3; index += 1) tokens[index] = await login(accounts[`participant${index}`]);
  const event = await createEvent(accounts.organizer, { code: 'TEAMEXPIRE1' });
  const firstTeam = await createTeam(request, tokens[1], event, 'First Invitation Team');
  const secondTeam = await createTeam(request, tokens[2], event, 'Second Invitation Team');
  const firstInvitation = await invite(request, tokens[1], firstTeam._id, accounts.participant3);
  assert.equal(firstInvitation.status, 201);

  const invitationIndex = 'unique_outstanding_competition_invitation_per_recipient';
  await TeamInvitation.collection.dropIndex(invitationIndex);
  const secondInvitationId = new mongoose.Types.ObjectId();
  await TeamInvitation.collection.insertOne({
    _id: secondInvitationId,
    team: secondTeam._id,
    event: event._id,
    inviter: accounts.participant2._id,
    recipient: accounts.participant3._id,
    recipientEmail: accounts.participant3.email,
    status: 'Pending',
    respondedAt: null,
    expiresAt: closing,
    revokedAt: null,
    createdAt: opening,
    updatedAt: opening
  });

  const accepted = await request(`/team-invitations/${firstInvitation.json.invitation._id}/accept`, {
    token: tokens[3],
    method: 'POST'
  });
  assert.equal(accepted.status, 200);
  assert.equal((await TeamInvitation.findById(firstInvitation.json.invitation._id)).status, 'Accepted');
  assert.equal((await TeamInvitation.findById(secondInvitationId)).status, 'Expired');
  await TeamInvitation.collection.createIndex(
    { event: 1, recipient: 1 },
    {
      unique: true,
      name: invitationIndex,
      partialFilterExpression: { status: 'Pending', recipient: { $type: 'objectId' } }
    }
  );
});

test('simultaneous team submissions cannot overbook and membership indexes preserve uniqueness', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const tokens = {};
  for (let index = 1; index <= 4; index += 1) tokens[index] = await login(accounts[`participant${index}`]);
  const event = await createEvent(accounts.organizer, { code: 'TEAMRACE1', capacity: 1 });
  const firstTeam = await createTeam(request, tokens[1], event, 'Race Team One');
  const secondTeam = await createTeam(request, tokens[3], event, 'Race Team Two');
  await inviteAndAccept(request, tokens[1], tokens[2], firstTeam._id, accounts.participant2);
  await inviteAndAccept(request, tokens[3], tokens[4], secondTeam._id, accounts.participant4);

  const results = await Promise.all([
    request(`/teams/${firstTeam._id}/register`, { token: tokens[1], method: 'POST' }),
    request(`/teams/${secondTeam._id}/register`, { token: tokens[3], method: 'POST' })
  ]);
  assert.ok(results.every(({ status }) => status === 201), results.map(({ json }) => json.message).join('; '));
  assert.equal(results.filter(({ json }) => json.registration.status === 'Confirmed').length, 1);
  assert.equal(results.filter(({ json }) => json.registration.status === 'Waiting List').length, 1);
  assert.equal(await Registration.countDocuments({ event: event._id, status: 'Confirmed' }), 1);
  assert.equal(await Registration.countDocuments({ event: event._id, status: 'Waiting List' }), 1);

  const collision = await request('/teams', {
    token: tokens[2],
    method: 'POST',
    body: { name: 'Should Be Rejected', eventId: String(event._id) }
  });
  assert.equal(collision.status, 409);
  assert.equal(await Team.countDocuments({ event: event._id }), 2);
});
