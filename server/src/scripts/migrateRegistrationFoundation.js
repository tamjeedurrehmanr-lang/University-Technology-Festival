import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import Registration from '../models/Registration.js';

function isLegacyRegistrationIndex(index) {
  const fields = Object.entries(index.key || {});
  return index.unique === true
    && !index.partialFilterExpression
    && fields.length === 2
    && fields[0][0] === 'user'
    && fields[0][1] === 1
    && fields[1][0] === 'event'
    && fields[1][1] === 1;
}

export async function migrateLegacyRegistrationRecords(database) {
  const registrations = database.collection('registrations');
  const users = database.collection('users');
  const legacyRecords = await registrations.find({ entryType: { $exists: false } }).toArray();
  let migratedCount = 0;

  for (const registration of legacyRecords) {
    const statusMap = {
      Registered: 'Confirmed',
      Cancelled: 'Withdrawn'
    };
    const status = statusMap[registration.registrationStatus];
    const submittedAt = registration.registeredAt || registration.createdAt;
    if (!registration.user || !status || !submittedAt) {
      throw new Error('Legacy registration is missing a participant, supported status, or timestamp.');
    }

    const participant = await users.findOne(
      { _id: registration.user },
      { projection: { division: 1 } }
    );
    const divisionFields = ['A', 'B', 'C'].includes(participant?.division)
      ? { divisionSnapshot: participant.division }
      : {};
    const fields = {
      participant: registration.user,
      entryType: 'Individual',
      status,
      submittedAt,
      activeEntry: status === 'Confirmed',
      legacyEntry: true,
      ...(status === 'Confirmed'
        ? { confirmedAt: registration.registeredAt || submittedAt }
        : { withdrawnAt: registration.cancelledAt || submittedAt }),
      ...divisionFields
    };
    await registrations.updateOne({ _id: registration._id }, { $set: fields });
    migratedCount += 1;
  }

  const indexes = await registrations.indexes();
  const legacyIndex = indexes.find(isLegacyRegistrationIndex);
  if (legacyIndex) await registrations.dropIndex(legacyIndex.name);

  await Registration.createIndexes();
  return { migratedCount, droppedLegacyUniqueIndex: Boolean(legacyIndex) };
}

async function runMigration() {
  const uri = process.env.MONGODB_TEST_URI;
  if (!uri) throw new Error('MONGODB_TEST_URI is required.');
  const databaseName = decodeURIComponent(new URL(uri).pathname.replace(/^\/+/, '').split('/')[0] || '');
  if (!/test/i.test(databaseName)) {
    throw new Error('The migration is restricted to a dedicated test database whose name contains "test".');
  }

  await mongoose.connect(uri);
  const result = await migrateLegacyRegistrationRecords(mongoose.connection.db);
  console.log(`Migrated ${result.migratedCount} legacy registrations; legacy unique index dropped: ${result.droppedLegacyUniqueIndex}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runMigration()
    .catch((error) => {
      console.error('Registration migration failed.', error?.name || 'Error');
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    });
}
