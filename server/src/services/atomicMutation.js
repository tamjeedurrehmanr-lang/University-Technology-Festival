import mongoose from 'mongoose';
import HttpError from '../utils/HttpError.js';
import { isTransactionCapableTopology } from '../config/database.js';

let topologyCheck;

async function mongoSupportsTransactions() {
  if (!topologyCheck) {
    topologyCheck = mongoose.connection.db.admin().command({ hello: 1 })
      .then(isTransactionCapableTopology)
      .catch((error) => {
        topologyCheck = undefined;
        throw error;
      });
  }
  return topologyCheck;
}

mongoose.connection.on('disconnected', () => { topologyCheck = undefined; });

export async function runAtomicMutation({
  mutate,
  rollback,
  supportsTransactions = mongoSupportsTransactions,
  startSession = () => mongoose.startSession()
}) {
  if (await supportsTransactions()) {
    const session = await startSession();
    try {
      let result;
      await session.withTransaction(async () => {
        result = await mutate(session);
      });
      return result;
    } finally {
      await session.endSession();
    }
  }

  try {
    return await mutate(null);
  } catch (error) {
    try {
      await rollback();
    } catch (rollbackError) {
      console.error('Atomic mutation rollback failed.', {
        errorName: error?.name || 'Error',
        rollbackErrorName: rollbackError?.name || 'Error'
      });
      throw new HttpError(500, 'The operation failed and its rollback could not be completed.');
    }
    throw error;
  }
}
