import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import OrganizerLock from '../models/OrganizerLock.js';
import HttpError from '../utils/HttpError.js';

const festivalMutationLockId = new mongoose.Types.ObjectId('ffffffffffffffffffffffff');
const lockDurationMs = 5 * 60 * 1000;
const lockRetryIntervalMs = 25;

export async function withFestivalMutationLock(operation, { waitForLock = false, waitTimeoutMs = 10_000 } = {}) {
  const token = randomUUID();
  let acquired = false;
  const deadline = Date.now() + (waitForLock ? waitTimeoutMs : 0);
  while (!acquired) {
    const now = new Date();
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
      acquired = Boolean(lock && lock.token === token);
    } catch (error) {
      if (error.code !== 11000) throw error;
    }

    if (!acquired) {
      if (!waitForLock || Date.now() >= deadline) {
        throw new HttpError(409, 'Another festival event update is in progress. Please retry.');
      }
      await new Promise((resolve) => setTimeout(resolve, lockRetryIntervalMs));
    }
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
