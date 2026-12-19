import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import Registration from '../src/models/Registration.js';
import { migrateLegacyRegistrationRecords } from '../src/scripts/migrateRegistrationFoundation.js';

function isolatedTestUri(baseUri) {
  const uri = new URL(baseUri);
  const database = uri.pathname.replace(/^\/+/, '').split('/')[0];
  assert.match(database, /test/i, 'MONGODB_TEST_URI must name a dedicated test database.');
  uri.pathname = `/utf_migration_test_${randomUUID().replace(/-/g, '')}`;
  return uri.toString();
}

test('legacy registration migration preserves records and replaces the blocking unique index', {
  skip: !process.env.MONGODB_TEST_URI
}, async (t) => {
  await mongoose.connect(isolatedTestUri(process.env.MONGODB_TEST_URI));
  t.after(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  const users = mongoose.connection.db.collection('users');
  const registrations = mongoose.connection.db.collection('registrations');
  const participantId = new mongoose.Types.ObjectId();
  const eventId = new mongoose.Types.ObjectId();
  const submittedAt = new Date('2031-01-01T10:00:00Z');
  await users.insertOne({ _id: participantId, division: 'B' });
  await registrations.createIndex({ user: 1, event: 1 }, { unique: true, name: 'user_1_event_1' });
  await registrations.insertOne({
    user: participantId,
    event: eventId,
    registrationStatus: 'Registered',
    registeredAt: submittedAt
  });
  await registrations.insertOne({
    user: participantId,
    event: new mongoose.Types.ObjectId(),
    registrationStatus: 'Cancelled',
    registeredAt: submittedAt,
    cancelledAt: new Date('2031-01-02T10:00:00Z')
  });

  const result = await migrateLegacyRegistrationRecords(mongoose.connection.db);
  assert.equal(result.migratedCount, 2);
  assert.equal(result.droppedLegacyUniqueIndex, true);
  assert.equal(await registrations.countDocuments(), 2);

  const active = await registrations.findOne({ event: eventId });
  assert.equal(active.entryType, 'Individual');
  assert.equal(active.status, 'Confirmed');
  assert.equal(active.activeEntry, true);
  assert.equal(active.divisionSnapshot, 'B');
  assert.equal(active.submittedAt.toISOString(), submittedAt.toISOString());

  const indexes = await registrations.indexes();
  assert.equal(indexes.some(({ name }) => name === 'user_1_event_1'), false);
  assert.ok(indexes.some(({ name }) => name === 'unique_active_individual_event_entry'));
  assert.ok(indexes.some(({ name }) => name === 'entries_by_event_waitlist_priority'));

  const rerun = await migrateLegacyRegistrationRecords(mongoose.connection.db);
  assert.equal(rerun.migratedCount, 0);
  assert.equal(rerun.droppedLegacyUniqueIndex, false);
  assert.equal(await Registration.countDocuments(), 2);
});
