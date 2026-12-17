import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import OrganizerLock from '../models/OrganizerLock.js';
import HttpError from '../utils/HttpError.js';

const festivalMutationLockId = new mongoose.Types.ObjectId('ffffffffffffffffffffffff');
const lockDurationMs = 5 * 60 * 1000;

export async function withFestivalMutationLock(operation) {
  const token = randomUUID();
  const now = new Date();
  let acquired = false;
  try {
    const lock = await OrganizerLock.findOneAndUpdate(
      {
        _id: festivalMutationLockId,
        $or: [{ lockedUntil: null }, { lockedUntil: { $lt: now } }]
      },
      {
        $set: { token, lockedUntil: new Date(now.getTime() + lockDurationMs) }
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
    if (!lock || lock.token !== token) {
      throw new HttpError(409, 'Another festival event update is in progress. Please retry.');
    }
    acquired = true;
  } catch (error) {
    if (error.code === 11000) {
      throw new HttpError(409, 'Another festival event update is in progress. Please retry.');
    }
    throw error;
  }

  try {
    return await operation();
  } finally {
    if (acquired) {
      try {
        await OrganizerLock.updateOne(
          { _id: festivalMutationLockId, token },
          { $set: { token: null, lockedUntil: null } }
        );
      } catch (error) {
        console.error('Failed to release the festival mutation lock; it will expire automatically.', {
          errorName: error?.name || 'Error'
        });
      }
    }
  }
}
