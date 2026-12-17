import app from '../server/src/app.js';
import connectDatabase from '../server/src/config/database.js';

let databaseReady;

export default async function handler(req, res) {
  if (!databaseReady) {
    databaseReady = connectDatabase().catch((error) => {
      databaseReady = undefined;
      throw error;
    });
  }
  await databaseReady;
  return app(req, res);
}
