import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import app from '../src/app.js';
import Event from '../src/models/Event.js';
import Festival from '../src/models/Festival.js';
import Notification from '../src/models/Notification.js';
import Registration from '../src/models/Registration.js';
import Team from '../src/models/Team.js';
import TeamInvitation from '../src/models/TeamInvitation.js';
import TeamMembership from '../src/models/TeamMembership.js';
import User from '../src/models/User.js';
import { processFestivalLifecycleAtClock } from '../src/services/registrationLifecycleService.js';

const password = 'lifecycle-test-password';
const opensAt = new Date('2031-03-16T04:00:00.000Z');
const closesAt = new Date('2031-03-16T06:00:00.000Z');

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_lifecycle_test_${randomUUID().replace(/-/g, '')}`;
  return uri.toString();
}

async function createContext(t) {
  await mongoose.connect(isolatedTestUri(process.env.MONGODB_TEST_URI));
  let server;
  t.after(async () => {
    if (server) await new Promise((resolve, reject) =>
      server.close((error) => error ? reject(error) : resolve()));
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });
  await Promise.all([
    Event.init(), Festival.init(), Notification.init(), Registration.init(),
    Team.init(), TeamInvitation.init(), TeamMembership.init(), User.init()
  ]);
  await Festival.create({
    profileId: 'UTF-LIFE-2031',
    title: 'Lifecycle Test Festival',
    startDate: '2031-03-15',
    festivalClock: opensAt,
    openingTime: '09:00',
    closingTime: '21:00',
    datesLocked: true
  });
  const hash = await bcrypt.hash(password, 4);
  const accounts = {};
  for (const [key, role, division] of [
    ['organizer', 'Organizer', null],
    ['otherOrganizer', 'Organizer', null],
    ['admin', 'Admin', null],
    ['alpha', 'Participant', 'A'],
    ['bravo', 'Participant', 'B'],
    ['charlie', 'Participant', 'C'],
    ['delta', 'Participant', 'A'],
    ['echo', 'Participant', 'B']
  ]) {
    accounts[key] = await User.create({
      name: key,
      email: `${key}@lifecycle-test.invalid`,
      password: hash,
      role,
      status: 'Active',
      ...(division ? { university: 'Test University', division } : {})
    });
  }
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
  const login = async (user) => {
    const result = await request('/auth/login', {
      method: 'POST',
      body: { email: user.email, password }
    });
    assert.equal(result.status, 200);
    return result.json.token;
  };
  return { accounts, request, login };
}

async function createEvent(organizer, { code, format = 'Workshop', capacity = 1, closes = closesAt }) {
  return Event.create({
    code,
    title: `Lifecycle ${code}`,
    description: 'Lifecycle integration fixture.',
    format,
    capacity,
    fee: 0,
    eventDate: '2031-03-16',
    eventStartTime: '10:00',
    eventEndTime: '12:00',
    venue: 'Test Hall',
    opensAt,
    closesAt: closes,
    organizer,
    status: 'published'
  });
}

async function createIndividualEntry(event, participant, status, submittedAt) {
  return Registration.create({
    user: participant._id,
    participant: participant._id,
    event: event._id,
    entryType: 'Individual',
    eventCodeSnapshot: event.code,
    divisionSnapshot: participant.division,
    submittedAt,
    confirmedAt: status === 'Confirmed' ? new Date() : null,
    status,
    activeEntry: true
  });
}

async function createTeamEntry(event, team, members, status, submittedAt) {
  const roster = members.map((member) => ({
    participant: member._id,
    name: member.name,
    university: member.university,
    division: member.division
  }));
  return Registration.create({
    user: team.captain,
    event: event._id,
    eventCodeSnapshot: event.code,
    team: team._id,
    entryType: 'Team',
    originalCaptain: team.captain,
    originalTeamRoster: roster,
    divisionSnapshot: members.find(({ _id }) => String(_id) === String(team.captain)).division,
    submittedAt,
    confirmedAt: status === 'Confirmed' ? new Date() : null,
    status,
    activeEntry: true
  });
}

test('division-prioritized promotion preserves entry history and notifications are private and idempotent', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const [organizerToken, otherOrganizerToken, adminToken, alphaToken, bravoToken, charlieToken, deltaToken] = await Promise.all([
    login(accounts.organizer),
    login(accounts.otherOrganizer),
    login(accounts.admin),
    login(accounts.alpha),
    login(accounts.bravo),
    login(accounts.charlie),
    login(accounts.delta)
  ]);
  const event = await createEvent(accounts.organizer, { code: 'LIFECYCLE1', capacity: 1 });
  const instant = new Date('2031-03-16T04:30:00.000Z');
  const confirmed = await createIndividualEntry(event, accounts.charlie, 'Confirmed', instant);
  const lowerPriority = await createIndividualEntry(event, accounts.bravo, 'Waiting List', instant);
  const higherPriority = await createIndividualEntry(event, accounts.alpha, 'Waiting List', instant);
  const sameDivisionLater = await createIndividualEntry(event, accounts.delta, 'Waiting List', instant);

  assert.equal((await request(`/organizer/events/${event.id}/registrations`, { token: otherOrganizerToken })).status, 404);
  const report = await request(`/organizer/events/${event.id}/registrations`, { token: organizerToken });
  assert.equal(report.status, 200, report.json.message);
  assert.equal(report.json.event.confirmedRegistrationCount, 1);
  assert.equal(report.json.waitingList[0]._id, String(higherPriority._id));
  assert.equal(report.json.waitingList[0].priority, 1);
  assert.deepEqual(report.json.waitingList.map(({ _id }) => _id), [
    String(higherPriority._id),
    String(sameDivisionLater._id),
    String(lowerPriority._id)
  ]);
  assert.equal((await request(`/admin/events/${event.id}/registrations`, { token: adminToken })).status, 200);

  const invalidWithdrawal = await request(
    `/organizer/events/${event.id}/registrations/${confirmed.id}/withdraw`,
    { token: organizerToken, method: 'POST', body: { reason: 'no' } }
  );
  assert.equal(invalidWithdrawal.status, 400);
  assert.equal((await Registration.findById(confirmed.id)).status, 'Confirmed');

  const withdrawal = await request(
    `/organizer/events/${event.id}/registrations/${confirmed.id}/withdraw`,
    { token: organizerToken, method: 'POST', body: { reason: 'Schedule changed by organizer' } }
  );
  assert.equal(withdrawal.status, 200);
  const withdrawn = await Registration.findById(confirmed.id);
  const promoted = await Registration.findById(higherPriority.id);
  const stillWaiting = await Registration.findById(lowerPriority.id);
  assert.equal(withdrawn.status, 'Withdrawn');
  assert.equal(String(withdrawn.withdrawnBy), String(accounts.organizer._id));
  assert.equal(withdrawn.withdrawalReason, 'Schedule changed by organizer');
  assert.equal(promoted.status, 'Confirmed');
  assert.equal(promoted.submittedAt.toISOString(), instant.toISOString());
  assert.ok(promoted.confirmedAt);
  assert.equal((await Registration.findById(sameDivisionLater.id)).status, 'Waiting List');
  assert.equal(stillWaiting.status, 'Waiting List');

  await processFestivalLifecycleAtClock(opensAt, { lock: false });
  assert.equal(await Notification.countDocuments({
    recipient: accounts.alpha._id,
    notificationType: 'WaitingListPromoted'
  }), 1);
  assert.equal(await Notification.countDocuments({
    recipient: accounts.alpha._id,
    dedupeKey: `registration:${higherPriority._id}:promoted:${accounts.alpha._id}`
  }), 1);
  const privateAttempt = await request(`/notifications/${(await Notification.findOne({ recipient: accounts.charlie._id })).id}/read`, {
    token: alphaToken,
    method: 'PATCH'
  });
  assert.equal(privateAttempt.status, 404);

  const unread = await request('/notifications?unreadOnly=true&page=1&limit=2', { token: alphaToken });
  assert.equal(unread.status, 200);
  assert.equal(unread.json.pagination.unreadCount, 1);
  assert.equal(unread.json.notifications.length, 1);
  const noteId = unread.json.notifications[0]._id;
  assert.equal((await request(`/notifications/${noteId}/read`, { token: alphaToken, method: 'PATCH' })).status, 200);
  assert.equal((await request(`/notifications/${noteId}/read`, { token: alphaToken, method: 'PATCH' })).status, 200);
  assert.equal((await request('/notifications/unread-count', { token: alphaToken })).json.unreadCount, 0);
  const readOnly = await request('/notifications?readOnly=true', { token: alphaToken });
  assert.equal(readOnly.json.notifications[0].isRead, true);
  assert.equal((await request('/notifications/read-all', { token: alphaToken, method: 'PATCH' })).status, 200);

  const competition = await createEvent(accounts.organizer, { code: 'LIFECYCLE2', format: 'Competition', capacity: 1 });
  const teamOne = await Team.create({
    name: 'Confirmed Team', code: 'LIFETEAM1', event: competition._id,
    captain: accounts.charlie._id, status: 'Locked'
  });
  const teamTwo = await Team.create({
    name: 'Waiting Team', code: 'LIFETEAM2', event: competition._id,
    captain: accounts.delta._id, status: 'Locked'
  });
  await TeamMembership.create([
    { team: teamOne._id, event: competition._id, participant: accounts.charlie._id, membershipStatus: 'Active' },
    { team: teamOne._id, event: competition._id, participant: accounts.echo._id, membershipStatus: 'Active' },
    { team: teamTwo._id, event: competition._id, participant: accounts.delta._id, membershipStatus: 'Active' },
    { team: teamTwo._id, event: competition._id, participant: accounts.bravo._id, membershipStatus: 'Active' }
  ]);
  const teamConfirmed = await createTeamEntry(competition, teamOne, [accounts.charlie, accounts.echo], 'Confirmed', instant);
  const teamWaiting = await createTeamEntry(competition, teamTwo, [accounts.delta, accounts.bravo], 'Waiting List', instant);
  const teamWithdrawal = await request(`/teams/${teamOne.id}/register`, {
    token: charlieToken,
    method: 'DELETE'
  });
  assert.equal(teamWithdrawal.status, 200);
  assert.equal((await Team.findById(teamOne.id)).status, 'Recruiting');
  assert.equal((await Registration.findById(teamConfirmed.id)).status, 'Withdrawn');
  assert.equal((await Registration.findById(teamWaiting.id)).status, 'Confirmed');
  assert.equal((await request(`/teams/${teamOne.id}/register`, { token: deltaToken, method: 'DELETE' })).status, 403);
  assert.equal(await Notification.countDocuments({
    recipient: accounts.bravo._id,
    notificationType: 'WaitingListPromoted',
    registration: teamWaiting._id
  }), 1);
});

test('temporarily blocked division-priority entries retain their queue position', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const [organizerToken] = await Promise.all([login(accounts.organizer)]);
  const event = await createEvent(accounts.organizer, { code: 'BLOCKED1', capacity: 4 });
  const instant = new Date(Date.now() - 1000);
  const charlieConfirmed = await createIndividualEntry(event, accounts.charlie, 'Confirmed', instant);
  await createIndividualEntry(event, accounts.echo, 'Confirmed', instant);
  const alphaWaiting = await createIndividualEntry(event, accounts.alpha, 'Waiting List', instant);
  const deltaWaiting = await createIndividualEntry(event, accounts.delta, 'Waiting List', instant);
  const bravoWaiting = await createIndividualEntry(event, accounts.bravo, 'Waiting List', instant);

  const allowanceEvents = [];
  for (const code of ['ALLOW01', 'ALLOW02', 'ALLOW03']) {
    const otherEvent = await createEvent(accounts.organizer, { code });
    allowanceEvents.push(otherEvent);
    await createIndividualEntry(otherEvent, accounts.alpha, 'Confirmed', instant);
  }
  const before = await request(`/organizer/events/${event.id}/registrations`, { token: organizerToken });
  assert.equal(before.json.waitingList[0]._id, String(alphaWaiting._id));
  assert.equal(before.json.waitingList[0].blockers[0].reason, 'Confirmed-entry limit reached.');

  const firstWithdrawal = await request(
    `/organizer/events/${event.id}/registrations/${charlieConfirmed.id}/withdraw`,
    { token: organizerToken, method: 'POST', body: { reason: 'Opening more seats' } }
  );
  assert.equal(firstWithdrawal.status, 200);
  assert.equal((await Registration.findById(deltaWaiting.id)).status, 'Confirmed');
  assert.equal((await Registration.findById(bravoWaiting.id)).status, 'Confirmed');
  const stillBlocked = await Registration.findById(alphaWaiting.id);
  assert.equal(stillBlocked.status, 'Waiting List');
  assert.equal(stillBlocked.submittedAt.toISOString(), instant.toISOString());

  const releasedAllowance = await Registration.findOne({
    event: allowanceEvents[0]._id,
    participant: accounts.alpha._id,
    status: 'Confirmed'
  });
  await Registration.updateOne(
    { _id: releasedAllowance._id, status: 'Confirmed' },
    { $set: { status: 'Withdrawn', activeEntry: false, withdrawnAt: new Date(), withdrawnBy: accounts.alpha._id } }
  );
  await processFestivalLifecycleAtClock(opensAt, { lock: false });
  const promoted = await Registration.findById(alphaWaiting.id);
  assert.equal(promoted.status, 'Confirmed');
  assert.equal(promoted.submittedAt.toISOString(), instant.toISOString());
  assert.equal(promoted.confirmedAt > instant, true);
});

test('festival clock crossing expires every waiting entry and invitation in closing order', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const [adminToken] = await Promise.all([login(accounts.admin)]);
  const firstClose = new Date('2031-03-16T05:00:00.000Z');
  const secondClose = new Date('2031-03-16T05:30:00.000Z');
  const first = await createEvent(accounts.organizer, { code: 'CLOSEA', capacity: 2, closes: firstClose });
  const second = await createEvent(accounts.organizer, { code: 'CLOSEB', closes: secondClose });
  const competition = await createEvent(accounts.organizer, { code: 'CLOSEC', format: 'Competition', closes: secondClose });
  const instant = new Date('2031-03-16T04:45:00.000Z');
  const confirmedAtFirst = await createIndividualEntry(first, accounts.charlie, 'Confirmed', instant);
  const firstWait = await createIndividualEntry(first, accounts.alpha, 'Waiting List', instant);
  const secondWait = await createIndividualEntry(second, accounts.bravo, 'Waiting List', instant);
  const team = await Team.create({
    name: 'Closing Team', code: 'CLOSETEAM', event: competition._id,
    captain: accounts.charlie._id, status: 'Locked'
  });
  await TeamMembership.create([
    { team: team._id, event: competition._id, participant: accounts.charlie._id, membershipStatus: 'Active' },
    { team: team._id, event: competition._id, participant: accounts.delta._id, membershipStatus: 'Active' }
  ]);
  const teamWait = await createTeamEntry(competition, team, [accounts.charlie, accounts.delta], 'Waiting List', instant);
  const invitation = await TeamInvitation.create({
    team: team._id,
    event: competition._id,
    inviter: accounts.charlie._id,
    recipient: accounts.alpha._id,
    recipientEmail: accounts.alpha.email,
    status: 'Pending',
    expiresAt: secondClose
  });

  const changed = await request('/admin/festival', {
    token: adminToken,
    method: 'PUT',
    body: {
      title: 'Lifecycle Test Festival',
      startDate: '2031-03-15',
      openingTime: '09:00',
      closingTime: '21:00',
      festivalClock: '2031-03-16T06:00:00.000Z'
    }
  });
  assert.equal(changed.status, 200);
  assert.equal((await Registration.findById(firstWait.id)).status, 'Expired');
  assert.equal((await Registration.findById(confirmedAtFirst.id)).status, 'Confirmed');
  assert.equal((await Registration.findById(secondWait.id)).status, 'Expired');
  assert.equal((await Registration.findById(teamWait.id)).status, 'Expired');
  assert.equal((await Team.findById(team.id)).status, 'Recruiting');
  assert.equal((await TeamInvitation.findById(invitation.id)).status, 'Expired');
  assert.ok((await Registration.findById(teamWait.id)).expiredAt);
  assert.ok((await TeamInvitation.findById(invitation.id)).respondedAt);
  const ordered = await processFestivalLifecycleAtClock(new Date('2031-03-16T06:00:00.000Z'), { lock: false });
  assert.deepEqual(ordered.closed.map(({ eventCode }) => eventCode), ['CLOSEA', 'CLOSEB', 'CLOSEC']);
  assert.ok(ordered.closed.every(({ expiredEntries, expiredInvitations }) =>
    expiredEntries === 0 && expiredInvitations === 0));

  assert.equal(await Notification.countDocuments({
    recipient: accounts.charlie._id,
    notificationType: 'RegistrationExpired',
    registration: teamWait._id
  }), 1);
  assert.equal(await Notification.countDocuments({
    recipient: accounts.delta._id,
    notificationType: 'RegistrationExpired',
    registration: teamWait._id
  }), 1);
  assert.equal(await Notification.countDocuments({
    recipient: accounts.alpha._id,
    notificationType: 'InvitationExpired',
    invitation: invitation._id
  }), 1);
  assert.equal(await Notification.countDocuments({
    recipient: accounts.alpha._id,
    dedupeKey: `registration:${firstWait._id}:expired-at-close:${accounts.alpha._id}`
  }), 1);
});
