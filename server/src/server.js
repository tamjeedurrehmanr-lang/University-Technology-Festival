import app from './app.js';
import { config } from './config/env.js';
import connectDatabase from './config/database.js';
import mongoose from 'mongoose';

try {
  if (!config.mongoUri || !config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error('MONGODB_URI and a JWT_SECRET of at least 32 characters are required.');
  }
  await connectDatabase();
  app.listen(config.port, () => {
    console.log(`University Technology Festival server listening on port ${config.port}`);
  });
} catch (error) {
  await mongoose.disconnect();
  const knownStartupErrors = new Set([
    'MONGODB_URI and a JWT_SECRET of at least 32 characters are required.',
    'Could not verify production MongoDB transaction support.',
    'Production MongoDB must be a replica set or sharded cluster to support transactions.'
  ]);
  console.error(knownStartupErrors.has(error.message)
    ? error.message
    : 'Server startup failed. Verify backend configuration and MongoDB availability.', {
      errorName: error?.name || 'Error'
    });
  process.exitCode = 1;
}
