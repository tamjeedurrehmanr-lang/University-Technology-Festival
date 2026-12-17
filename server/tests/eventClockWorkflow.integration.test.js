import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import app from '../src/app.js';
import Event from '../src/models/Event.js';
import Festival from '../src/models/Festival.js';
import User from '../src/models/User.js';
import { pktIso } from '../../client/src/utils/format.js';

const password = 'workflow-test-password';
const festivalStartDate = '2031-03-15';
const initialClock = new Date('2031-03-16T03:00:00.000Z');

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_test_${randomUUID().replace(/-/g, '')}`;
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
  await Festival.create({
    profileId: 'UTF-2031',
    title: 'Workflow Test Festival',
    startDate: festivalStartDate,
    festivalClock: initialClock,
    openingTime: '09:00',
    closingTime: '21:00',
    datesLocked: false
  });

  const passwordHash = await bcrypt.hash(password, 4);
  const accounts = {};
  for (const role of ['Admin', 'Organizer', 'Organizer', 'Participant', 'Judge']) {
    const index = Object.values(accounts).filter((account) => account.role === role).length + 1;
    const key = `${role.toLowerCase()}${index}`;
    accounts[key] = await User.create({
      name: `${role} ${index}`,
      email: `${key}@workflow-test.invalid`,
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
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    const json = await response.json();
    return { status: response.status, json };
  };
  const login = async (account) => {
    const { status, json } = await request('/auth/login', {
      method: 'POST',
      body: { email: account.email, password }
    });
    assert.equal(status, 200);
    return json.token;
  };

  return { accounts, request, login };
}

function eventInput(code, overrides = {}) {
  return {
    code,
    title: `Workflow ${code}`,
    description: 'Disposable event integration fixture.',
    format: 'Workshop',
    capacity: 12,
    fee: 1000,
    opensAt: '2031-03-16T04:00:00.000Z',
    closesAt: '2031-03-16T06:00:00.000Z',
    eventDate: '2031-03-16',
    eventStartTime: '10:00',
    eventEndTime: '12:00',
    venue: 'Festival Hall',
    ...overrides
  };
}

async function createDraft(request, token, input) {
  const result = await request('/organizer/events', { token, method: 'POST', body: input });
  assert.equal(result.status, 201);
  assert.equal(result.json.event.status, 'draft');
  return result.json.event;
}

test('event creation, owner/Admin publishing, visibility, and workshop limits work end-to-end', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const organizerOneToken = await login(accounts.organizer1);
  const organizerTwoToken = await login(accounts.organizer2);
  const adminToken = await login(accounts.admin1);

  const ownedDraft = await createDraft(request, organizerOneToken, eventInput('OWNER1'));
  assert.equal(String(ownedDraft.organizer), String(accounts.organizer1._id));
  assert.equal((await Event.findById(ownedDraft._id)).status, 'draft');

  const wrongOwnerAttempt = await request(`/organizer/events/${ownedDraft._id}/publish`, {
    token: organizerTwoToken,
    method: 'POST'
  });
  assert.equal(wrongOwnerAttempt.status, 404);
  assert.equal((await Event.findById(ownedDraft._id)).status, 'draft');

  const adminPublish = await request(`/admin/events/${ownedDraft._id}/publish`, {
    token: adminToken,
    method: 'POST'
  });
  assert.equal(adminPublish.status, 200);
  assert.equal(adminPublish.json.event.status, 'published');
  assert.equal((await Event.findById(ownedDraft._id)).status, 'published');
  assert.equal((await Festival.findOne()).datesLocked, true);

  const publicEvents = await request('/public/events');
  assert.equal(publicEvents.status, 200);
  assert.ok(publicEvents.json.events.some((event) => event._id === ownedDraft._id));

  const beforeClockDraft = await createDraft(request, organizerOneToken, eventInput('BEFORECLOCK', {
    opensAt: '2031-03-16T02:00:00.000Z',
    closesAt: '2031-03-16T03:00:00.000Z'
  }));
  const rejectedPublish = await request(`/organizer/events/${beforeClockDraft._id}/publish`, {
    token: organizerOneToken,
    method: 'POST'
  });
  assert.equal(rejectedPublish.status, 409);
  assert.match(rejectedPublish.json.message, /stored festival clock/i);
  assert.equal((await Event.findById(beforeClockDraft._id)).status, 'draft');

  const competition = await createDraft(request, organizerTwoToken, eventInput('COMPET1', {
    format: 'Competition'
  }));
  const competitionPublish = await request(`/organizer/events/${competition._id}/publish`, {
    token: organizerTwoToken,
    method: 'POST'
  });
  assert.equal(competitionPublish.status, 200);

  const workshopOne = await createDraft(request, organizerOneToken, eventInput('WORKS1', {
    opensAt: '2031-03-16T08:00:00.000Z',
    closesAt: '2031-03-16T10:00:00.000Z'
  }));
  const workshopTwo = await createDraft(request, organizerTwoToken, eventInput('WORKS2', {
    opensAt: '2031-03-16T09:00:00.000Z',
    closesAt: '2031-03-16T11:00:00.000Z'
  }));
  assert.equal((await request(`/organizer/events/${workshopOne._id}/publish`, {
    token: organizerOneToken,
    method: 'POST'
  })).status, 200);
  assert.equal((await request(`/organizer/events/${workshopTwo._id}/publish`, {
    token: organizerTwoToken,
    method: 'POST'
  })).status, 200);

  const overlappingWorkshop = await createDraft(request, organizerTwoToken, eventInput('WORKS3', {
    opensAt: '2031-03-16T09:30:00.000Z',
    closesAt: '2031-03-16T11:30:00.000Z'
  }));
  const overlapResponse = await request(`/organizer/events/${overlappingWorkshop._id}/publish`, {
    token: organizerTwoToken,
    method: 'POST'
  });
  assert.equal(overlapResponse.status, 409);
  assert.equal((await Event.findById(overlappingWorkshop._id)).status, 'draft');
});

test('Admin clock advances in PKT, persists across dashboards, updates states, and rejects invalid access or time', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const { accounts, request, login } = await createContext(t);
  const adminToken = await login(accounts.admin1);
  const organizerToken = await login(accounts.organizer1);
  const participantToken = await login(accounts.participant1);
  const judgeToken = await login(accounts.judge1);

  const event = await createDraft(request, organizerToken, eventInput('CLOCKEVT', {
    opensAt: '2031-03-16T04:00:00.000Z',
    closesAt: '2031-03-16T05:00:00.000Z'
  }));
  assert.equal((await request(`/organizer/events/${event._id}/publish`, {
    token: organizerToken,
    method: 'POST'
  })).status, 200);

  const updateClock = async (token, clock) => request('/admin/festival', {
    token,
    method: 'PUT',
    body: {
      title: 'Workflow Test Festival',
      startDate: festivalStartDate,
      openingTime: '09:00',
      closingTime: '21:00',
      festivalClock: clock
    }
  });

  assert.equal((await request('/admin/festival', { method: 'PUT', body: {} })).status, 401);
  for (const token of [organizerToken, participantToken, judgeToken]) {
    assert.equal((await updateClock(token, pktIso('2031-03-08T09:00'))).status, 403);
  }

  const firstClock = pktIso('2031-03-16T08:30');
  assert.equal(firstClock, '2031-03-16T03:30:00.000Z');
  const advanced = await updateClock(adminToken, firstClock);
  assert.equal(advanced.status, 200);
  assert.equal(new Date(advanced.json.festival.festivalClock).toISOString(), firstClock);

  for (const [path, token] of [
    ['/admin/dashboard', adminToken],
    ['/organizer/dashboard', organizerToken],
    ['/participant/dashboard', participantToken]
  ]) {
    const dashboard = await request(path, { token });
    assert.equal(dashboard.status, 200);
    assert.equal(new Date(dashboard.json.festival.festivalClock).toISOString(), firstClock);
  }

  const openingTime = pktIso('2031-03-16T09:00');
  assert.equal((await updateClock(adminToken, openingTime)).status, 200);
  const participantAtOpening = await request('/participant/dashboard', { token: participantToken });
  assert.equal(participantAtOpening.json.events.find((item) => item._id === event._id).state, 'Open');

  const closingTime = pktIso('2031-03-16T10:00');
  assert.equal((await updateClock(adminToken, closingTime)).status, 200);
  const participantAtClosing = await request('/participant/dashboard', { token: participantToken });
  assert.equal(participantAtClosing.json.events.find((item) => item._id === event._id).state, 'Closed');

  const backwards = await updateClock(adminToken, pktIso('2031-03-16T09:59'));
  assert.equal(backwards.status, 400);
  const imprecise = await updateClock(adminToken, '2031-03-16T05:00:30.000Z');
  assert.equal(imprecise.status, 400);
  const invalidDate = await updateClock(adminToken, 'not-a-date');
  assert.equal(invalidDate.status, 400);
  assert.equal(
    new Date((await Festival.findOne()).festivalClock).toISOString(),
    closingTime
  );

  const reloginToken = await login(accounts.admin1);
  const refreshed = await request('/admin/dashboard', { token: reloginToken });
  assert.equal(new Date(refreshed.json.festival.festivalClock).toISOString(), closingTime);
  assert.equal(refreshed.json.festival.datesLocked, true);
});
