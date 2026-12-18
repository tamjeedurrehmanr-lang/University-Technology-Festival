import app from '../server/src/app.js';
import connectDatabase from '../server/src/config/database.js';
import { config } from '../server/src/config/env.js';

let databaseReady;

export default async function handler(req, res) {
  const mongoUriConfigured = Boolean(config.mongoUri);
  const jwtSecretConfigured = Boolean(config.jwtSecret && config.jwtSecret.length >= 32);
  if (!mongoUriConfigured || !jwtSecretConfigured) {
    console.error('Vercel API startup blocked by missing configuration.', {
      mongoUriConfigured,
      jwtSecretConfigured
    });
    return res.status(503).json({
      message: 'Server configuration is incomplete. Set MONGODB_URI and a JWT_SECRET of at least 32 characters in Vercel.'
    });
  }

  if (!databaseReady) {
    databaseReady = connectDatabase().catch((error) => {
      databaseReady = undefined;
      console.error('Vercel API database connection failed.', {
        errorName: error?.name || 'Error'
      });
      throw error;
    });
  }
  try {
    await databaseReady;
  } catch {
    return res.status(503).json({
      message: 'The database is unavailable. Check MONGODB_URI, Atlas network access, and Vercel function logs.'
    });
  }
  return app(req, res);
}
