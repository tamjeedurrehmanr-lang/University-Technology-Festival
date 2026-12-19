import { timingSafeEqual } from 'node:crypto';
import { config } from '../config/env.js';
import { closeEventsAtCurrentFestivalClock } from '../services/registrationLifecycleService.js';
import HttpError from '../utils/HttpError.js';

export async function processClosures(req, res) {
  const expected = config.cronSecret;
  if (!expected) throw new HttpError(503, 'Scheduled lifecycle processing is not configured.');
  const authorization = req.get('authorization') || '';
  const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  if (expectedBuffer.length !== suppliedBuffer.length ||
      !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
    throw new HttpError(401, 'Scheduled lifecycle authorization is invalid.');
  }
  res.json(await closeEventsAtCurrentFestivalClock());
}
