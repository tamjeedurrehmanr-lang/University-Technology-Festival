import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import Event from '../src/models/Event.js';
import Festival from '../src/models/Festival.js';
import { publishOrganizerEvent } from '../src/services/eventService.js';
import { updateFestivalSettings } from '../src/services/festivalService.js';
import { maxWorkshopOverlap } from '../src/utils/festival.js';

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_test_${randomUUID().replace(/-/g, '')}`;
  return uri.toString();
}

function snapshot(document) {
  return JSON.stringify(document.toObject());
}

test('publication preserves records on rejection and compensates a partial standalone write', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const uri = isolatedTestUri(process.env.MONGODB_TEST_URI);
  await mongoose.connect(uri);
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const organizerOne = new mongoose.Types.ObjectId();
  const organizerTwo = new mongoose.Types.ObjectId();
  const start = new Date('2030-03-15T09:00:00Z');
  const end = new Date('2030-03-15T12:00:00Z');
  const createEvent = (suffix, organizer, status, fee) => Event.create({
    code: `IT${suffix}`,
    title: `Integration Event ${suffix}`,
    description: 'Temporary publication integration fixture.',
    format: 'Workshop',
    capacity: 20,
    fee,
    opensAt: start,
    closesAt: end,
    organizer,
    status
  });

  await Festival.create({
    profileId: 'UTF-2030',
    title: 'Integration Festival',
    startDate: '2030-03-15',
    festivalClock: new Date('2030-03-01T00:00:00Z'),
    openingTime: '09:00',
    closingTime: '21:00',
    datesLocked: false
  });
  const rejected = await createEvent('C', new mongoose.Types.ObjectId(), 'draft', 500);
  const draftBeforeDateChange = snapshot(await Event.findById(rejected.id));
  const changedFestival = await updateFestivalSettings({
    title: 'Integration Festival',
    startDate: '2030-03-16',
    openingTime: '09:00',
    closingTime: '21:00',
    festivalClock: new Date('2030-03-01T00:00:00Z')
  });
  assert.equal(changedFestival.startDate, '2030-03-16');
  assert.equal(snapshot(await Event.findById(rejected.id)), draftBeforeDateChange);
  assert.equal(changedFestival.datesLocked, false);

  await createEvent('A', organizerOne, 'published', 500);
  await createEvent('B', organizerTwo, 'published', 500);
  await createEvent('X', new mongoose.Types.ObjectId(), 'published', 700);

  const rejectedEventBefore = snapshot(await Event.findById(rejected.id));
  const festivalBefore = snapshot(await Festival.findOne());
  const publishedCountBefore = await Event.countDocuments({ status: 'published' });
  await assert.rejects(
    publishOrganizerEvent(rejected.id, rejected.organizer.toString()),
    { status: 409 }
  );
  assert.equal(snapshot(await Event.findById(rejected.id)), rejectedEventBefore);
  assert.equal(snapshot(await Festival.findOne()), festivalBefore);
  assert.equal(await Event.countDocuments({ status: 'published' }), publishedCountBefore);

  const candidate = await createEvent('D', new mongoose.Types.ObjectId(), 'draft', 700);
  const concurrentCandidate = await createEvent('E', new mongoose.Types.ObjectId(), 'draft', 700);
  const candidateBefore = snapshot(await Event.findById(candidate.id));
  const festivalBeforeFailure = snapshot(await Festival.findOne());
  const originalSave = Festival.prototype.save;
  Festival.prototype.save = async function (...args) {
    if (this.datesLocked) throw new Error('injected festival write failure');
    return originalSave.apply(this, args);
  };
  try {
    await assert.rejects(
      publishOrganizerEvent(candidate.id, candidate.organizer.toString()),
      /injected festival write failure/
    );
  } finally {
    Festival.prototype.save = originalSave;
  }
  assert.equal(snapshot(await Event.findById(candidate.id)), candidateBefore);
  assert.equal(snapshot(await Festival.findOne()), festivalBeforeFailure);
  assert.equal(await Event.countDocuments({ status: 'published' }), publishedCountBefore);

  const concurrentResults = await Promise.allSettled([
    publishOrganizerEvent(candidate.id, candidate.organizer.toString()),
    publishOrganizerEvent(concurrentCandidate.id, concurrentCandidate.organizer.toString())
  ]);
  assert.equal(concurrentResults.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(concurrentResults.filter((result) => result.status === 'rejected').length, 1);
  assert.equal(concurrentResults.find((result) => result.status === 'rejected').reason.status, 409);
  assert.equal((await Event.findById(candidate.id)).status === 'published' ||
    (await Event.findById(concurrentCandidate.id)).status === 'published', true);
  assert.equal((await Festival.findOne()).datesLocked, true);
  assert.equal(await Event.countDocuments({ status: 'published' }), publishedCountBefore + 1);
  const festivalAfterPublication = snapshot(await Festival.findOne());
  await assert.rejects(updateFestivalSettings({
    title: 'Integration Festival',
    startDate: '2030-03-17',
    openingTime: '09:00',
    closingTime: '21:00',
    festivalClock: new Date('2030-03-01T00:00:00Z')
  }), { status: 409 });
  assert.equal(snapshot(await Festival.findOne()), festivalAfterPublication);
});

test('simultaneous same-fee Workshop publications across organizers never exceed the limit', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  const uri = isolatedTestUri(process.env.MONGODB_TEST_URI);
  await mongoose.connect(uri);
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  await Festival.create({
    profileId: 'UTF-2031',
    title: 'Concurrency Test Festival',
    startDate: '2031-03-15',
    festivalClock: new Date('2031-03-01T00:00:00Z'),
    openingTime: '09:00',
    closingTime: '21:00',
    datesLocked: false
  });

  const organizers = Array.from({ length: 3 }, () => new mongoose.Types.ObjectId());
  const candidates = await Promise.all(organizers.map((organizer, index) => Event.create({
    code: `RACE${index + 1}`,
    title: `Concurrent Workshop ${index + 1}`,
    description: 'Temporary concurrent publication fixture.',
    format: 'Workshop',
    capacity: 10,
    fee: 1000,
    opensAt: new Date('2031-03-10T04:00:00Z'),
    closesAt: new Date('2031-03-11T04:00:00Z'),
    organizer,
    status: 'draft'
  })));

  const simultaneousResults = await Promise.allSettled(candidates.map((event) =>
    publishOrganizerEvent(event.id, event.organizer.toString())
  ));
  let published = await Event.find({ status: 'published' });
  assert.ok(published.length >= 1);
  assert.ok(published.length <= 2);

  for (const candidate of candidates) {
    if (published.length === 2) break;
    const current = await Event.findById(candidate.id);
    if (current.status === 'published') continue;
    await publishOrganizerEvent(current.id, current.organizer.toString());
    published = await Event.find({ status: 'published' });
  }

  assert.equal(published.length, 2);
  assert.equal(maxWorkshopOverlap(published), 2);
  const rejectedCandidate = await Event.findOne({ status: 'draft' });
  const eventBeforeRejection = snapshot(rejectedCandidate);
  const festivalBeforeRejection = snapshot(await Festival.findOne());
  await assert.rejects(
    publishOrganizerEvent(rejectedCandidate.id, rejectedCandidate.organizer.toString()),
    { status: 409 }
  );
  assert.equal(snapshot(await Event.findById(rejectedCandidate.id)), eventBeforeRejection);
  assert.equal(snapshot(await Festival.findOne()), festivalBeforeRejection);
  assert.equal(await Event.countDocuments({ status: 'published' }), 2);
  assert.ok(simultaneousResults.some((result) => result.status === 'fulfilled'));
});
