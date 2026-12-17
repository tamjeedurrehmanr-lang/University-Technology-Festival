import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import Event from '../models/Event.js';
import Festival from '../models/Festival.js';
import OrganizerLock from '../models/OrganizerLock.js';
import User from '../models/User.js';
import { createOrganizerEvent, publishOrganizerEvent } from '../services/eventService.js';
import { createInitialFestivalSettings, getFestival, updateFestivalSettings } from '../services/festivalService.js';
import HttpError from '../utils/HttpError.js';
import { eventState, festivalDateRange, maxWorkshopOverlap } from '../utils/festival.js';
import { schemas } from '../utils/validationSchemas.js';

const festivalSettings = {
  title: 'University Technology Festival 2027',
  startDate: '2027-03-15',
  openingTime: '09:00',
  closingTime: '21:00'
};
const publicationClock = new Date('2027-01-01T00:00:00.000Z');
const finalFestivalClock = new Date('2027-03-07T18:00:00.000Z');
const minutesInSevenDays = 7 * 24 * 60;

function stableObjectId(namespace, value) {
  const hex = createHash('sha256').update(`${namespace}:${value}`).digest('hex').slice(0, 24);
  return new mongoose.Types.ObjectId(hex);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function readAccounts() {
  const entries = [
    { key: 'admin', name: process.env.ADMIN_NAME || 'Festival Administrator', role: 'Admin', email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
    { key: 'organizerOne', name: 'Organizer One', role: 'Organizer', email: process.env.ORGANIZER_ONE_EMAIL, password: process.env.ORGANIZER_ONE_PASSWORD },
    { key: 'organizerTwo', name: 'Organizer Two', role: 'Organizer', email: process.env.ORGANIZER_TWO_EMAIL, password: process.env.ORGANIZER_TWO_PASSWORD }
  ];
  const missing = entries.filter((entry) => !entry.email || !entry.password);
  assert(missing.length === 0, `Set development credentials for: ${missing.map((entry) => entry.key).join(', ')}.`);

  return entries.map((entry) => {
    const credentials = schemas.login.parse({ email: entry.email, password: entry.password });
    const name = entry.name.trim();
    assert(name.length >= 2 && name.length <= 100, `The ${entry.key} name is invalid.`);
    assert(!/(replace|change.?me|placeholder|your_)/i.test(credentials.password), `Replace the ${entry.key} password placeholder in server/.env.`);
    assert(!/(your-|example\.)/i.test(credentials.email), `Replace the ${entry.key} email placeholder in server/.env.`);
    return {
      ...entry,
      name,
      email: credentials.email,
      password: credentials.password,
      id: stableObjectId('utf-development-user', credentials.email)
    };
  });
}

function createFixtures(accounts) {
  const accountIds = Object.fromEntries(accounts.map((account) => [account.key, account.id]));
  const fixtures = [
    {
      code: 'WEBDEV27',
      title: 'Web Development Workshop',
      description: 'Build a responsive web application with modern HTML, CSS, JavaScript, and React fundamentals.',
      format: 'Workshop',
      capacity: 20,
      fee: 1500,
      eventDate: '2027-03-15',
      eventStartTime: '09:00',
      eventEndTime: '11:00',
      venue: 'Main Hall A',
      opensAt: new Date('2027-02-01T04:00:00.000Z'),
      closesAt: new Date('2027-02-10T12:00:00.000Z'),
      organizer: accountIds.organizerOne
    },
    {
      code: 'AIWORK27',
      title: 'Artificial Intelligence Workshop',
      description: 'Explore practical machine-learning workflows, data preparation, model evaluation, and responsible AI.',
      format: 'Workshop',
      capacity: 18,
      fee: 1200,
      eventDate: '2027-03-15',
      eventStartTime: '11:30',
      eventEndTime: '13:00',
      venue: 'Innovation Lab 2',
      opensAt: new Date('2027-03-06T04:00:00.000Z'),
      closesAt: new Date('2027-03-09T15:00:00.000Z'),
      organizer: accountIds.organizerTwo
    },
    {
      code: 'CYBER27',
      title: 'Cybersecurity Workshop',
      description: 'Practice defensive security concepts, threat modelling, secure configuration, and incident response.',
      format: 'Workshop',
      capacity: 16,
      fee: 1200,
      eventDate: '2027-03-16',
      eventStartTime: '09:00',
      eventEndTime: '11:00',
      venue: 'Secure Systems Lab',
      opensAt: new Date('2027-03-08T05:00:00.000Z'),
      closesAt: new Date('2027-03-10T15:00:00.000Z'),
      organizer: accountIds.organizerOne
    },
    {
      code: 'ROBO27',
      title: 'Robotics Workshop',
      description: 'Prototype a sensor-driven robot and learn the basics of embedded systems and control logic.',
      format: 'Workshop',
      capacity: 20,
      fee: 1500,
      eventDate: '2027-03-16',
      eventStartTime: '11:30',
      eventEndTime: '13:30',
      venue: 'Robotics Workshop',
      opensAt: new Date('2027-02-20T05:00:00.000Z'),
      closesAt: new Date('2027-03-05T13:00:00.000Z'),
      organizer: accountIds.organizerTwo
    },
    {
      code: 'CODECOMP27',
      title: 'Programming Competition',
      description: 'Solve algorithmic challenges in a timed team competition focused on correctness and efficiency.',
      format: 'Competition',
      capacity: 20,
      fee: 500,
      eventDate: '2027-03-15',
      eventStartTime: '14:00',
      eventEndTime: '16:00',
      venue: 'Competition Arena',
      opensAt: new Date('2027-03-06T07:00:00.000Z'),
      closesAt: new Date('2027-03-08T17:00:00.000Z'),
      organizer: accountIds.organizerOne
    },
    {
      code: 'UIUXCOMP27',
      title: 'UI/UX Design Competition',
      description: 'Design an accessible, user-centred interface in response to a festival challenge brief.',
      format: 'Competition',
      capacity: 15,
      fee: 0,
      eventDate: '2027-03-17',
      eventStartTime: '09:00',
      eventEndTime: '11:00',
      venue: 'Design Studio',
      opensAt: new Date('2027-03-10T04:00:00.000Z'),
      closesAt: new Date('2027-03-12T15:00:00.000Z'),
      organizer: accountIds.organizerTwo
    },
    {
      code: 'ROBOCOMP27',
      title: 'Robotics Competition',
      description: 'Compete in a robotics challenge testing navigation, teamwork, and autonomous decision-making.',
      format: 'Competition',
      capacity: 12,
      fee: 1000,
      eventDate: '2027-03-17',
      eventStartTime: '14:00',
      eventEndTime: '16:00',
      venue: 'Robotics Arena',
      opensAt: new Date('2027-03-13T04:00:00.000Z'),
      closesAt: new Date('2027-03-14T13:00:00.000Z'),
      organizer: accountIds.organizerOne
    }
  ].map((fixture) => ({
    ...fixture,
    _id: stableObjectId('utf-development-event', fixture.code),
    description: fixture.description.trim()
  }));

  const dateRange = festivalDateRange(festivalSettings.startDate);
  const finalClock = finalFestivalClock.getTime();
  assert(finalClock % 60000 === 0, 'The fixture festival clock must use one-minute precision.');
  assert(finalClock <= dateRange.start.getTime() - minutesInSevenDays * 60000,
    'The fixture festival clock must be at least seven days before the first festival date.');
  for (const fixture of fixtures) {
    schemas.event.parse(fixture);
    assert(publicationClock < fixture.opensAt, `Seed event ${fixture.code} must open after the publication clock.`);
    assert(fixture.closesAt < dateRange.start, `Seed event ${fixture.code} must close before the first festival date.`);
  }
  return fixtures;
}

function festivalMatches(festival) {
  return festival.profileId === `UTF-${festivalSettings.startDate.slice(0, 4)}` &&
    festival.title === festivalSettings.title &&
    festival.startDate === festivalSettings.startDate &&
    festival.openingTime === festivalSettings.openingTime &&
    festival.closingTime === festivalSettings.closingTime &&
    [publicationClock.getTime(), finalFestivalClock.getTime()].includes(new Date(festival.festivalClock).getTime());
}

function eventMatches(existing, fixture) {
  return existing._id.equals(fixture._id) &&
    existing.code === fixture.code &&
    existing.title === fixture.title &&
    existing.description === fixture.description &&
    existing.format === fixture.format &&
    existing.capacity === fixture.capacity &&
    existing.fee === fixture.fee &&
    new Date(existing.opensAt).getTime() === fixture.opensAt.getTime() &&
    new Date(existing.closesAt).getTime() === fixture.closesAt.getTime() &&
    existing.organizer.toString() === fixture.organizer.toString() &&
    ['draft', 'published'].includes(existing.status);
}

async function inspectExistingAccounts(accounts) {
  for (const account of accounts) {
    const [byEmail, byId] = await Promise.all([
      User.findOne({ email: account.email }).select('+password'),
      User.findById(account.id).select('+password')
    ]);
    if (byEmail) {
      assert(byEmail._id.equals(account.id) && byEmail.role === account.role,
        `The configured ${account.key} email conflicts with an existing user; no user was changed.`);
      assert(byId?._id.equals(byEmail._id),
        `The configured ${account.key} identifier conflicts with existing user data; no user was changed.`);
      assert(await bcrypt.compare(account.password, byEmail.password),
        `The configured ${account.key} password does not match the existing development account; no user was changed.`);
      account.existing = true;
    } else {
      assert(!byId, `The deterministic ${account.key} identifier belongs to another user; no user was changed.`);
      account.existing = false;
    }
  }
}

async function inspectExistingFestival() {
  const festivals = await Festival.find().sort({ createdAt: 1 });
  assert(festivals.length <= 1, 'Multiple festival records exist; resolve them before running the development seed.');
  const festival = festivals[0] || null;
  if (festival) {
    assert(festivalMatches(festival),
      'An existing festival differs from this development fixture; no festival record was changed.');
    if (new Date(festival.festivalClock).getTime() === finalFestivalClock.getTime()) {
      assert(festival.datesLocked, 'The final fixture clock exists without the permanent date lock; resolve this conflict manually.');
    }
  }
  return festival;
}

async function inspectExistingEvents(fixtures, festival) {
  for (const fixture of fixtures) {
    const [byCode, byId] = await Promise.all([
      Event.findOne({ code: fixture.code }),
      Event.findById(fixture._id)
    ]);
    if (byCode || byId) {
      assert(byCode && byId && byCode._id.equals(byId._id) && eventMatches(byCode, fixture),
        `Seed event code ${fixture.code} conflicts with an existing record; no event was changed.`);
      if (festival && festival.festivalClock >= fixture.opensAt && byCode.status !== 'published') {
        throw new Error(`Seed event ${fixture.code} cannot be published without moving the festival clock backward.`);
      }
      fixture.existing = byCode;
    } else {
      fixture.existing = null;
      if (festival && festival.festivalClock >= fixture.opensAt) {
        throw new Error(`Seed event ${fixture.code} cannot be published at the existing festival clock.`);
      }
    }
  }

  const seedIds = new Set(fixtures.map((fixture) => fixture._id.toString()));
  const currentWorkshops = await Event.find({ format: 'Workshop', status: 'published' })
    .select('opensAt closesAt fee format status organizer');
  const unrelatedWorkshops = currentWorkshops.filter((event) => !seedIds.has(event._id.toString()));
  assert(maxWorkshopOverlap(unrelatedWorkshops) <= 2,
    'Existing published workshops already violate the overlap limit; resolve them before seeding.');
  const plannedWorkshops = fixtures
    .filter((fixture) => fixture.format === 'Workshop')
    .map((fixture) => ({ ...fixture, status: 'published' }));
  assert(maxWorkshopOverlap([...unrelatedWorkshops, ...plannedWorkshops]) <= 2,
    'The seed workshops conflict with existing published events; no seed events were created.');
}

async function createMissingAccounts(accounts) {
  for (const account of accounts) {
    if (account.existing) continue;
    const password = await bcrypt.hash(account.password, 12);
    try {
      await User.create({
        _id: account.id,
        name: account.name,
        email: account.email,
        password,
        role: account.role,
        university: 'University Technology Festival',
        division: null
      });
    } catch (error) {
      if (error.code === 11000) {
        throw new Error(`The configured ${account.key} account conflicted during creation; no existing user was overwritten.`);
      }
      throw error;
    }
  }
}

async function ensureFestival(festival) {
  if (festival) return festival;
  const created = await createInitialFestivalSettings({
    ...festivalSettings,
    festivalClock: publicationClock
  });
  assert(!created.datesLocked, 'A newly initialized festival must begin with datesLocked false.');
  return created;
}

async function createAndPublishEvents(fixtures) {
  for (const fixture of fixtures) {
    let event = fixture.existing;
    if (!event) {
      const { existing, ...eventData } = fixture;
      await createOrganizerEvent(eventData, fixture.organizer.toString());
      event = await Event.findById(fixture._id);
      assert(event, `Seed event ${fixture.code} was not stored.`);
    }
    if (event.status !== 'published') {
      await publishOrganizerEvent(event.id, fixture.organizer.toString());
    }
  }
}

async function setFinalFestivalClock() {
  const festival = await getFestival();
  assert(festival, 'Festival settings were not stored.');
  const currentClock = new Date(festival.festivalClock).getTime();
  if (currentClock === finalFestivalClock.getTime()) return festival;
  assert(currentClock === publicationClock.getTime(),
    'The stored festival clock differs from the seed fixture; it was not changed.');
  return updateFestivalSettings({
    ...festivalSettings,
    festivalClock: finalFestivalClock
  });
}

async function verifySeed(accounts, fixtures) {
  const festivalCount = await Festival.countDocuments();
  const festival = await getFestival();
  assert(festivalCount === 1 && festival, 'Exactly one festival record must exist.');
  assert(festival.datesLocked, 'Publishing seed events must permanently lock festival dates.');
  assert(festivalMatches(festival), 'The stored festival configuration does not match the seed fixture.');

  const userIds = accounts.map((account) => account.id);
  const users = await User.find({ _id: { $in: userIds } }).select('+password');
  assert(users.length === accounts.length, 'All three development test accounts must exist.');
  for (const account of accounts) {
    const user = users.find((item) => item._id.equals(account.id));
    assert(user && user.role === account.role, `The ${account.key} role assignment is invalid.`);
    assert(user.password.startsWith('$2') && user.password !== account.password &&
      await bcrypt.compare(account.password, user.password),
    `The ${account.key} password is not stored as a valid bcrypt hash.`);
  }

  const seededEvents = await Event.find({ _id: { $in: fixtures.map((fixture) => fixture._id) } })
    .populate('organizer', 'role');
  assert(seededEvents.length >= 7, 'At least seven seeded events must exist.');
  assert(seededEvents.every((event) => event.status === 'published'), 'Every seeded event must be published.');
  assert(seededEvents.every((event) => event.organizer?.role === 'Organizer'),
    'Every seeded event must reference a valid Organizer account.');
  const codes = seededEvents.map((event) => event.code);
  assert(new Set(codes).size === codes.length, 'Seed event codes must be unique.');
  assert(seededEvents.some((event) => event.format === 'Workshop') &&
    seededEvents.some((event) => event.format === 'Competition'),
  'Both event formats must be represented.');
  assert(seededEvents.every((event) =>
    Number.isInteger(event.capacity) && event.capacity >= 1 && event.capacity <= 20 &&
    Number.isInteger(event.fee) && event.fee >= 0 && event.fee <= 4500 &&
    event.opensAt < event.closesAt
  ), 'A seeded event violates capacity, fee, or time validation.');

  const dateRange = festivalDateRange(festival.startDate);
  assert(festival.festivalClock <= new Date(dateRange.start.getTime() - minutesInSevenDays * 60000),
    'The stored festival clock must be at least seven days before the festival.');
  assert(seededEvents.every((event) => event.closesAt < dateRange.start),
    'Every seeded event must close before midnight on the first festival date.');

  const states = { Closed: 0, Open: 0, Upcoming: 0 };
  const formats = { Workshop: 0, Competition: 0 };
  for (const event of seededEvents) {
    states[eventState(event, festival.festivalClock)] += 1;
    formats[event.format] += 1;
  }
  assert(Object.values(states).every((count) => count > 0),
    'Seeded events must represent Closed, Open, and Upcoming states.');

  const publishedWorkshops = await Event.find({ status: 'published', format: 'Workshop' })
    .select('opensAt closesAt fee format status organizer');
  assert(maxWorkshopOverlap(publishedWorkshops) <= 2,
    'The published database exceeds the same-fee Workshop overlap limit.');

  const [userIndexes, eventIndexes] = await Promise.all([
    User.collection.indexes(),
    Event.collection.indexes()
  ]);
  assert(userIndexes.some((index) => index.key.email === 1 && index.unique),
    'The unique User email index is missing.');
  assert(eventIndexes.some((index) => index.key.code === 1 && index.unique),
    'The unique Event code index is missing.');

  return {
    states,
    formats,
    publishedCount: await Event.countDocuments({ status: 'published' })
  };
}

async function runSeed() {
  assert(config.nodeEnv === 'development', 'The development seed cannot run unless NODE_ENV=development.');
  assert(process.env.SEED_DEVELOPMENT_DATA === 'true',
    'Set SEED_DEVELOPMENT_DATA=true explicitly in the backend environment to run this seed.');
  assert(config.mongoUri && config.jwtSecret && config.jwtSecret.length >= 32,
    'Valid backend MONGODB_URI and JWT_SECRET values are required.');

  const accounts = readAccounts();
  const fixtures = createFixtures(accounts);
  await mongoose.connect(config.mongoUri);
  try {
    const registeredModels = ['User', 'Event', 'Festival', 'OrganizerLock'];
    assert(registeredModels.every((name) => mongoose.modelNames().includes(name)),
      'A required Mongoose model is not registered.');
    await Promise.all([User.init(), Event.init(), Festival.init(), OrganizerLock.init()]);

    await inspectExistingAccounts(accounts);
    const festival = await inspectExistingFestival();
    await inspectExistingEvents(fixtures, festival);

    await createMissingAccounts(accounts);
    await ensureFestival(festival);
    await createAndPublishEvents(fixtures);
    await setFinalFestivalClock();

    const verification = await verifySeed(accounts, fixtures);
    const accountSummary = accounts.map((account) =>
      `${account.role}: ${account.existing ? 'already present' : 'created'}`
    ).join('; ');
    console.log(`Development seed verified. ${accountSummary}. Seed events: ${fixtures.length}; published in database: ${verification.publishedCount}.`);
    console.log(`Seed event formats: ${JSON.stringify(verification.formats)}; states: ${JSON.stringify(verification.states)}.`);
    console.log('No passwords or database credentials were written to the log.');
  } finally {
    await mongoose.disconnect();
  }
}

runSeed().catch((error) => {
  const message = error instanceof HttpError
    ? error.message
    : 'Unexpected seed failure. Check development seed configuration and database availability.';
  console.error(`Development seed failed: ${message}`, { errorName: error?.name || 'Error' });
  process.exitCode = 1;
});
