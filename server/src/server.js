import app from './app.js';
import { config } from './config/env.js';
import connectDatabase from './config/database.js';
import mongoose from 'mongoose';
import { closeEventsAtCurrentFestivalClock } from './services/registrationLifecycleService.js';

try {
  if (!config.mongoUri || !config.jwtSecret || config.jwtSecret.length < 32) {
    throw new Error('MONGODB_URI and a JWT_SECRET of at least 32 characters are required.');
  }
  await connectDatabase();
  const server = app.listen(config.port, () => {
    console.log(`University Technology Festival server listening on port ${config.port}`);
  });
  const lifecycleTimer = setInterval(() => {
    closeEventsAtCurrentFestivalClock().catch((error) => {
      console.error('Festival lifecycle processing failed; it will retry on the next interval.', {
        errorName: error?.name || 'Error'
      });
    });
  }, 60_000);
  lifecycleTimer.unref();
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(lifecycleTimer);
    server.close(async (error) => {
      if (error) {
        console.error('HTTP server shutdown failed.', { errorName: error?.name || 'Error' });
        process.exitCode = 1;
      }
      try {
        await mongoose.disconnect();
      } catch (disconnectError) {
        console.error('MongoDB shutdown failed.', { errorName: disconnectError?.name || 'Error' });
        process.exitCode = 1;
      }
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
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
