import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import app from '../src/app.js';
import Event from '../src/models/Event.js';
import Festival from '../src/models/Festival.js';
import Registration from '../src/models/Registration.js';
import User from '../src/models/User.js';

const password = 'registration-test-password';
const festivalStartDate = '2031-03-15';
const opening = new Date('2031-03-16T04:00:00.000Z');
const closing = new Date('2031-03-16T06:00:00.000Z');

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_registration_test_${randomUUID().replace(/-/g, '')}`;
  return uri.toString();
}

async function createContext(t) {
  const uri = isolatedTestUri(process.env.MONGODB_TEST_URI);
  await mongoose.connect(uri);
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

  await Promise.all([Event.init(), Festival.init(), Registration.init(), User.init()]);
  await Festival.create({
    profileId: 'UTF-REG-2031',
    title: 'Registration Test Festival',
    startDate: festivalStartDate,
    festivalClock: opening,
    openingTime: '09:00',
    closingTime: '21:00',
    datesLocked: true
  });

  const passwordHash = await bcrypt.hash(password, 4);
  const accounts = {};
  for (const [key, role] of [
    ['organizer', 'Organizer'],
    ['organizer2', 'Organizer'],
    ['admin', 'Admin'],
    ['participant1', 'Participant'],
    ['participant2', 'Participant'],
    ['participant3', 'Participant'],
    ['participant4', 'Participant'],
    ['participant5', 'Participant']
  ]) {
    accounts[key] = await User.create({
      name: key,
      email: `${key}@registration-test.invalid`,
      password: passwordHash,
      role,
      ...(role === 'Participant' ? { university: 'Test University', division: 'A' } : {})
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
  const login = async (account) => {
    const result = await request('/auth/login', {
      method: 'POST',
      body: { email: account.email, password }
    });
    assert.equal(result.status, 200);
    return result.json.token;
  };

  return { accounts, request, login };
}

async function createPublishedEvent(organizer, {
  code,
  capacity = 2,
  format = 'Workshop',
  opensAt = opening,
  closesAt = closing,
  status = 'published'
} = {}) {
  return Event.create({
    code,
    title: `Registration ${code}`,
    description: 'Disposable registration integration fixture.',
    format,
    capacity,
    registeredCount: 0,
    fee: 0,
    eventDate: '2031-03-16',
    eventStartTime: '10:00',
    eventEndTime: '12:00',
    venue: 'Festival Hall',
    opensAt,
    closesAt,
    organizer,
    status
  });
}

test('participants register, cancel, retain history, and see dashboard updates', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const [participant1Token, participant2Token, participant3Token, participant4Token, organizerToken, organizer2Token] = await Promise.all([
    login(accounts.participant1),
    login(accounts.participant2),
    login(accounts.participant3),
    login(accounts.participant4),
    login(accounts.organizer),
    login(accounts.organizer2)
  ]);
  const event = await createPublishedEvent(accounts.organizer, { code: 'REGOPEN1' });
  const otherEvent = await createPublishedEvent(accounts.organizer, { code: 'REGOPEN2', capacity: 1 });
  const competition = await createPublishedEvent(accounts.organizer, {
    code: 'REGCOMP1',
    format: 'Competition'
  });

  assert.equal((await request(`/events/${event.id}/register`, { method: 'POST' })).status, 401);
  assert.equal((await request(`/events/${event.id}/registration`)).status, 401);
  assert.equal((await request('/users/my-registrations')).status, 401);
  assert.equal((await request(`/events/${event.id}/register`, { token: organizerToken, method: 'POST' })).status, 403);
  assert.equal((await request('/users/my-registrations', { token: organizerToken })).status, 403);

  const publicEvent = await request(`/public/events/${event.id}`);
  assert.equal(publicEvent.status, 200);
  assert.equal(publicEvent.json.event.availableSeats, 2);
  assert.equal(publicEvent.json.event.confirmedRegistrationCount, 0);
  assert.equal(publicEvent.json.event.waitingListSize, 0);
  assert.equal(publicEvent.json.event.venue, 'Festival Hall');

  const initialStatus = await request(`/events/${event.id}/registration`, { token: participant1Token });
  assert.equal(initialStatus.status, 200);
  assert.equal(initialStatus.json.registration, null);
  assert.equal(initialStatus.json.canRegister, true);

  const firstRegistration = await request(`/events/${event.id}/register`, {
    token: participant1Token,
    method: 'POST',
    body: { user: accounts.participant2.id, registeredCount: 0 }
  });
  assert.equal(firstRegistration.status, 201);
  assert.equal(firstRegistration.json.message, 'Your Workshop registration is confirmed.');
  assert.equal(firstRegistration.json.registration.status, 'Confirmed');
  assert.equal('user' in firstRegistration.json.registration, false);
  assert.equal(firstRegistration.json.event.availableSeats, 1);
  assert.equal(String((await Registration.findOne({ event: event.id })).user), String(accounts.participant1.id));

  const duplicate = await request(`/events/${event.id}/register`, { token: participant1Token, method: 'POST' });
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.json.message, /already registered/i);
  assert.equal((await Event.findById(event.id)).registeredCount, 0);

  assert.equal((await request(`/events/${otherEvent.id}/register`, {
    token: participant1Token,
    method: 'POST'
  })).status, 201);
  assert.equal((await request(`/events/${event.id}/register`, {
    token: participant2Token,
    method: 'POST'
  })).status, 201);
  assert.equal((await Event.findById(event.id)).registeredCount, 0);

  const individualCompetitionRegistration = await request(`/events/${competition.id}/register`, {
    token: participant3Token,
    method: 'POST'
  });
  assert.equal(individualCompetitionRegistration.status, 400);
  assert.equal((await Event.findById(competition.id)).registeredCount, 0);

  const fullEventAttempt = await request(`/events/${event.id}/register`, {
    token: participant3Token,
    method: 'POST'
  });
  assert.equal(fullEventAttempt.status, 201);
  assert.equal(fullEventAttempt.json.registration.status, 'Waiting List');
  assert.equal(fullEventAttempt.json.event.confirmedRegistrationCount, 2);
  assert.equal(fullEventAttempt.json.event.waitingListSize, 1);
  assert.equal(fullEventAttempt.json.event.availableSeats, 0);
  const queuedEntry = await Registration.findOne({ event: event.id, participant: accounts.participant3.id });

  const cancellation = await request(`/events/${event.id}/register`, {
    token: participant1Token,
    method: 'DELETE'
  });
  assert.equal(cancellation.status, 200);
  assert.equal(cancellation.json.registration.status, 'Withdrawn');
  assert.equal(cancellation.json.registration._id, firstRegistration.json.registration._id);
  assert.equal(cancellation.json.registration.submittedAt, firstRegistration.json.registration.submittedAt);
  assert.ok(cancellation.json.registration.withdrawnAt);
  assert.equal(cancellation.json.event.availableSeats, 0);
  assert.equal(cancellation.json.promotedCount, 1);
  assert.equal(cancellation.json.event.waitingListSize, 0);
  assert.equal((await Event.findById(event.id)).registeredCount, 0);
  assert.equal((await Registration.findOne({ user: accounts.participant1.id, event: event.id })).registrationStatus, 'Cancelled');
  const promotedEntry = await Registration.findOne({ event: event.id, participant: accounts.participant3.id });
  assert.equal(promotedEntry.status, 'Confirmed');
  assert.equal(String(promotedEntry._id), String(queuedEntry._id));
  assert.equal(promotedEntry.submittedAt.toISOString(), queuedEntry.submittedAt.toISOString());
  assert.ok(promotedEntry.confirmedAt);

  const otherUserCancellation = await request(`/events/${event.id}/register`, {
    token: participant4Token,
    method: 'DELETE'
  });
  assert.equal(otherUserCancellation.status, 404);
  const repeatedCancellation = await request(`/events/${event.id}/register`, {
    token: participant1Token,
    method: 'DELETE'
  });
  assert.equal(repeatedCancellation.status, 409);
  assert.equal(
    (await Registration.findById(firstRegistration.json.registration._id)).withdrawnAt.toISOString(),
    cancellation.json.registration.withdrawnAt
  );

  const reRegistration = await request(`/events/${event.id}/register`, {
    token: participant1Token,
    method: 'POST'
  });
  assert.equal(reRegistration.status, 201);
  assert.equal(reRegistration.json.registration.status, 'Waiting List');
  assert.notEqual(reRegistration.json.registration._id, firstRegistration.json.registration._id);
  assert.equal((await Event.findById(event.id)).registeredCount, 0);
  assert.equal(await Registration.countDocuments({ user: accounts.participant1.id, event: event.id }), 2);

  const duplicateWaitlist = await request(`/events/${event.id}/register`, {
    token: participant3Token,
    method: 'POST'
  });
  assert.equal(duplicateWaitlist.status, 409);
  assert.match(duplicateWaitlist.json.message, /already registered/i);
  const fullAfterReRegistration = await request(`/events/${event.id}/register`, {
    token: participant4Token,
    method: 'POST'
  });
  assert.equal(fullAfterReRegistration.status, 201);
  assert.equal(fullAfterReRegistration.json.registration.status, 'Waiting List');
  const publicStats = await request(`/public/events/${event.id}`);
  assert.equal(publicStats.json.event.confirmedRegistrationCount, 2);
  assert.equal(publicStats.json.event.waitingListSize, 2);
  assert.equal(publicStats.json.event.availableSeats, 0);
  const organizerEvents = await request('/organizer/events', { token: organizerToken });
  const organizerStats = organizerEvents.json.events.find((item) => item._id === event.id);
  assert.equal(organizerStats.capacity, 2);
  assert.equal(organizerStats.confirmedRegistrationCount, 2);
  assert.equal(organizerStats.availableSeats, 0);
  assert.equal(organizerStats.waitingListSize, 2);
  assert.equal(organizerStats.closesAt, event.closesAt.toISOString());
  assert.equal('registrations' in organizerStats, false);
  assert.deepEqual((await request('/organizer/events', { token: organizer2Token })).json.events, []);
  assert.equal((await request('/organizer/events', { token: participant1Token })).status, 403);

  const myRegistrations = await request('/users/my-registrations', { token: participant1Token });
  assert.equal(myRegistrations.status, 200);
  assert.equal(myRegistrations.json.registrations.length, 3);
  assert.deepEqual(
    myRegistrations.json.registrations
      .filter((item) => String(item.event._id) === String(event.id))
      .map((item) => item.status),
    ['Waiting List', 'Withdrawn']
  );

  const dashboard = await request('/participant/dashboard', { token: participant1Token });
  assert.equal(dashboard.status, 200);
  assert.equal(dashboard.json.registrations.length, 3);
  assert.equal(dashboard.json.registrations.filter((item) => item.status === 'Confirmed').length, 1);
  assert.equal(dashboard.json.allowance.confirmedCount, 1);
  assert.equal(dashboard.json.allowance.remaining, 2);

  const newLoginToken = await login(accounts.participant1);
  const afterLogin = await request(`/events/${event.id}/registration`, { token: newLoginToken });
  assert.equal(afterLogin.status, 200);
  assert.equal(afterLogin.json.registration.status, 'Waiting List');
  assert.equal(afterLogin.json.canCancel, true);
  assert.equal(afterLogin.json.canRegister, false);
  assert.equal(afterLogin.json.event.availableSeats, 0);
});

test('registration windows, cancellation deadline, and concurrent capacity are enforced', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const participant1Token = await login(accounts.participant1);
  const participant2Token = await login(accounts.participant2);
  const festival = await Festival.findOne();
  const event = await createPublishedEvent(accounts.organizer, { code: 'REGWINDOW', capacity: 1 });

  festival.festivalClock = new Date(opening.getTime() - 1000);
  await festival.save();
  const tooEarly = await request(`/events/${event.id}/register`, {
    token: participant1Token,
    method: 'POST'
  });
  assert.equal(tooEarly.status, 409);
  assert.match(tooEarly.json.message, /not opened/i);

  festival.festivalClock = opening;
  await festival.save();
  const concurrent = await Promise.all([
    request(`/events/${event.id}/register`, { token: participant1Token, method: 'POST' }),
    request(`/events/${event.id}/register`, { token: participant2Token, method: 'POST' })
  ]);
  assert.equal(concurrent.filter((result) => result.status === 201).length, 2);
  assert.equal(concurrent.filter((result) => result.json.registration.status === 'Confirmed').length, 1);
  assert.equal(concurrent.filter((result) => result.json.registration.status === 'Waiting List').length, 1);
  assert.equal(await Registration.countDocuments({ event: event.id, status: 'Confirmed' }), 1);
  assert.equal(await Registration.countDocuments({ event: event.id, status: 'Waiting List' }), 1);
  assert.equal((await Event.findById(event.id)).registeredCount, 0);

  const confirmedResult = concurrent.find((result) => result.json.registration.status === 'Confirmed');
  const registeredUser = confirmedResult === concurrent[0] ? participant1Token : participant2Token;
  const waitlistedUser = confirmedResult === concurrent[0] ? participant2Token : participant1Token;
  const duplicateRequests = await Promise.all([
    request(`/events/${event.id}/register`, { token: registeredUser, method: 'POST' }),
    request(`/events/${event.id}/register`, { token: registeredUser, method: 'POST' })
  ]);
  assert.ok(duplicateRequests.every((result) => result.status === 409));
  assert.equal(await Registration.countDocuments({ event: event.id, status: 'Confirmed' }), 1);
  const otherUser = waitlistedUser;
  festival.festivalClock = closing;
  await festival.save();

  const afterClosing = await request(`/events/${event.id}/register`, {
    token: otherUser,
    method: 'POST'
  });
  assert.equal(afterClosing.status, 409);
  assert.match(afterClosing.json.message, /closed/i);

  const cancellationAfterDeadline = await request(`/events/${event.id}/register`, {
    token: registeredUser,
    method: 'DELETE'
  });
  assert.equal(cancellationAfterDeadline.status, 409);
  assert.match(cancellationAfterDeadline.json.message, /withdrawal is no longer available/i);
  assert.equal((await Event.findById(event.id)).registeredCount, 0);

  const missingEvent = await request(`/events/${new mongoose.Types.ObjectId()}/registration`, {
    token: participant1Token
  });
  assert.equal(missingEvent.status, 404);
});

test('confirmed-entry allowance, waiting-list eligibility, and withdrawal accounting are correct', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const participant1Token = await login(accounts.participant1);
  const participant2Token = await login(accounts.participant2);
  const confirmedEvents = await Promise.all([1, 2, 3].map((number) =>
    createPublishedEvent(accounts.organizer, { code: `ALLOW0${number}`, capacity: 2 })
  ));

  for (const [index, event] of confirmedEvents.entries()) {
    const result = await request(`/events/${event.id}/register`, {
      token: participant1Token,
      method: 'POST'
    });
    assert.equal(result.status, 201);
    assert.equal(result.json.registration.status, 'Confirmed');
    assert.equal(result.json.allowance.confirmedCount, index + 1);
  }
  assert.equal((await Registration.countDocuments({
    user: accounts.participant1.id,
    status: 'Confirmed'
  })), 3);

  const seatsAvailable = await createPublishedEvent(accounts.organizer, { code: 'ALLOWOPEN', capacity: 2 });
  const capReachedWithSeats = await request(`/events/${seatsAvailable.id}/register`, {
    token: participant1Token,
    method: 'POST'
  });
  assert.equal(capReachedWithSeats.status, 201);
  assert.equal(capReachedWithSeats.json.registration.status, 'Waiting List');
  assert.equal(capReachedWithSeats.json.event.availableSeats, 2);
  assert.equal(capReachedWithSeats.json.event.waitingListSize, 1);
  assert.equal(capReachedWithSeats.json.allowance.confirmedCount, 3);
  assert.equal(capReachedWithSeats.json.allowance.remaining, 0);

  const underLimit = await request(`/events/${seatsAvailable.id}/register`, {
    token: participant2Token,
    method: 'POST'
  });
  assert.equal(underLimit.status, 201);
  assert.equal(underLimit.json.registration.status, 'Confirmed');
  assert.equal(underLimit.json.event.availableSeats, 1);
  assert.equal(underLimit.json.allowance.confirmedCount, 1);

  const full = await createPublishedEvent(accounts.organizer, { code: 'ALLOWFULL', capacity: 1 });
  assert.equal((await request(`/events/${full.id}/register`, {
    token: participant2Token,
    method: 'POST'
  })).json.registration.status, 'Confirmed');
  const fullWaitlist = await request(`/events/${full.id}/register`, {
    token: participant1Token,
    method: 'POST'
  });
  assert.equal(fullWaitlist.status, 201);
  assert.equal(fullWaitlist.json.registration.status, 'Waiting List');
  assert.equal(fullWaitlist.json.event.availableSeats, 0);
  assert.equal((await request(`/events/${seatsAvailable.id}/registration`, {
    token: participant1Token
  })).json.allowance.confirmedCount, 3);

  const withdrawWaitlist = await request(`/events/${seatsAvailable.id}/register`, {
    token: participant1Token,
    method: 'DELETE'
  });
  assert.equal(withdrawWaitlist.status, 200);
  assert.equal(withdrawWaitlist.json.registration.status, 'Withdrawn');
  assert.equal(withdrawWaitlist.json.event.waitingListSize, 0);
  assert.equal(withdrawWaitlist.json.allowance.confirmedCount, 3);

  const withdrawConfirmed = await request(`/events/${confirmedEvents[0].id}/register`, {
    token: participant1Token,
    method: 'DELETE'
  });
  assert.equal(withdrawConfirmed.status, 200);
  assert.equal(withdrawConfirmed.json.allowance.confirmedCount, 2);
  assert.equal(withdrawConfirmed.json.allowance.remaining, 1);
  assert.equal(await Registration.countDocuments({
    _id: withdrawConfirmed.json.registration._id,
    status: 'Withdrawn'
  }), 1);

  const newlyEligible = await createPublishedEvent(accounts.organizer, { code: 'ALLOWNEW', capacity: 2 });
  const confirmationAfterWithdrawal = await request(`/events/${newlyEligible.id}/register`, {
    token: participant1Token,
    method: 'POST'
  });
  assert.equal(confirmationAfterWithdrawal.json.registration.status, 'Confirmed');
  assert.equal(confirmationAfterWithdrawal.json.allowance.confirmedCount, 3);
});

test('invalid, inactive, non-participant, and cross-user requests do not mutate registrations', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const participant1Token = await login(accounts.participant1);
  const participant2Token = await login(accounts.participant2);
  const participant5Token = await login(accounts.participant5);
  const organizerToken = await login(accounts.organizer);
  const event = await createPublishedEvent(accounts.organizer, { code: 'REGVALID1' });
  const competition = await createPublishedEvent(accounts.organizer, {
    code: 'REGVALID2',
    format: 'Competition'
  });
  const draft = await createPublishedEvent(accounts.organizer, {
    code: 'REGVALID3',
    status: 'draft'
  });
  const notOpen = await createPublishedEvent(accounts.organizer, {
    code: 'REGVALID4',
    opensAt: new Date(opening.getTime() + 60_000),
    closesAt: new Date(closing.getTime() + 60_000)
  });
  const confirmed = await request(`/events/${event.id}/register`, {
    token: participant1Token,
    method: 'POST'
  });
  assert.equal(confirmed.status, 201);
  assert.equal((await request('/events/not-an-object-id/registration', {
    token: participant2Token
  })).status, 400);

  assert.equal((await request(`/events/${competition.id}/register`, {
    token: participant2Token,
    method: 'POST'
  })).status, 400);
  assert.equal((await request(`/events/${draft.id}/register`, {
    token: participant2Token,
    method: 'POST'
  })).status, 404);
  assert.equal((await request(`/events/${notOpen.id}/register`, {
    token: participant2Token,
    method: 'POST'
  })).status, 409);
  assert.equal((await request(`/events/${event.id}/register`, {
    token: organizerToken,
    method: 'POST'
  })).status, 403);
  assert.equal((await request(`/events/${event.id}/register`, {
    token: participant2Token,
    method: 'DELETE'
  })).status, 404);

  await User.updateOne({ _id: accounts.participant5.id }, { $set: { status: 'Suspended' } });
  assert.equal((await request(`/events/${event.id}/register`, {
    token: participant5Token,
    method: 'POST'
  })).status, 403);

  const festival = await Festival.findOne();
  festival.festivalClock = closing;
  await festival.save();
  assert.equal((await request(`/events/${event.id}/register`, {
    token: participant2Token,
    method: 'POST'
  })).status, 409);
  assert.equal(await Registration.countDocuments({ event: event.id }), 1);
  assert.equal(await Registration.countDocuments({ event: competition.id }), 0);
  assert.equal(await Registration.countDocuments({ event: draft.id }), 0);
  assert.equal(await Registration.countDocuments({ event: notOpen.id }), 0);
});

test('organizers delete only their own pre-opening events without registration history', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const organizerToken = await login(accounts.organizer);
  const otherOrganizerToken = await login(accounts.organizer2);
  const participantToken = await login(accounts.participant1);
  const futureOpening = new Date(opening.getTime() + 60_000);
  const deletable = await createPublishedEvent(accounts.organizer, {
    code: 'REGDEL1',
    opensAt: futureOpening,
    closesAt: new Date(closing.getTime() + 60_000)
  });

  assert.equal((await request(`/organizer/events/${deletable.id}`, { method: 'DELETE' })).status, 401);
  assert.equal((await request(`/organizer/events/${deletable.id}`, {
    token: participantToken,
    method: 'DELETE'
  })).status, 403);
  assert.equal((await request(`/organizer/events/${deletable.id}`, {
    token: otherOrganizerToken,
    method: 'DELETE'
  })).status, 404);

  const deleted = await request(`/organizer/events/${deletable.id}`, {
    token: organizerToken,
    method: 'DELETE'
  });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.json.message, 'Event deleted successfully.');
  assert.equal(await Event.findById(deletable.id), null);

  const alreadyOpen = await createPublishedEvent(accounts.organizer, {
    code: 'REGDEL2',
    opensAt: opening,
    closesAt: closing
  });
  const openDelete = await request(`/organizer/events/${alreadyOpen.id}`, {
    token: organizerToken,
    method: 'DELETE'
  });
  assert.equal(openDelete.status, 409);
  assert.match(openDelete.json.message, /before registration opens/i);
  assert.ok(await Event.findById(alreadyOpen.id));

  const registeredEvent = await createPublishedEvent(accounts.organizer, { code: 'REGDEL3' });
  assert.equal((await request(`/events/${registeredEvent.id}/register`, {
    token: participantToken,
    method: 'POST'
  })).status, 201);
  const registeredDelete = await request(`/organizer/events/${registeredEvent.id}`, {
    token: organizerToken,
    method: 'DELETE'
  });
  assert.equal(registeredDelete.status, 409);
  assert.match(registeredDelete.json.message, /registration history/i);

  const cancelledHistoryEvent = await createPublishedEvent(accounts.organizer, { code: 'REGDEL4' });
  const anotherParticipantToken = await login(accounts.participant2);
  assert.equal((await request(`/events/${cancelledHistoryEvent.id}/register`, {
    token: anotherParticipantToken,
    method: 'POST'
  })).status, 201);
  assert.equal((await request(`/events/${cancelledHistoryEvent.id}/register`, {
    token: anotherParticipantToken,
    method: 'DELETE'
  })).status, 200);
  const cancelledHistoryDelete = await request(`/organizer/events/${cancelledHistoryEvent.id}`, {
    token: organizerToken,
    method: 'DELETE'
  });
  assert.equal(cancelledHistoryDelete.status, 409);
  assert.ok(await Event.findById(cancelledHistoryEvent.id));
});
