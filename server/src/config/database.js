import mongoose from 'mongoose';
import { config } from './env.js';

export function isTransactionCapableTopology(hello) {
  return Boolean(hello?.setName || hello?.msg === 'isdbgrid');
}

export default async function connectDatabase() {
  if (!config.mongoUri) throw new Error('MONGODB_URI is required to connect to the database.');
  await mongoose.connect(config.mongoUri);
  if (config.nodeEnv !== 'production') return;

  let hello;
  try {
    hello = await mongoose.connection.db.admin().command({ hello: 1 });
  } catch {
    await mongoose.disconnect();
    throw new Error('Could not verify production MongoDB transaction support.');
  }
  if (!isTransactionCapableTopology(hello)) {
    await mongoose.disconnect();
    throw new Error('Production MongoDB must be a replica set or sharded cluster to support transactions.');
  }
}
