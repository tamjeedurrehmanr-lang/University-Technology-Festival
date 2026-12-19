import Festival from '../models/Festival.js';
import Event from '../models/Event.js';
import HttpError from '../utils/HttpError.js';
import { isEventDateInFestival, validateClockPrecision, validateFestivalDates } from '../utils/festival.js';
import { schemas } from '../utils/validationSchemas.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { processFestivalLifecycleAtClock } from './registrationLifecycleService.js';

export const getFestival = () => Festival.findOne().sort({ createdAt: 1 });

export function validateFestivalSettingsChange(data, festival, events = []) {
  validateFestivalDates(data);
  validateClockPrecision(data.festivalClock);
  if (festival?.datesLocked && festival.startDate !== data.startDate) {
    throw new HttpError(409, 'Festival dates are locked after the first event is published.');
  }
  if (festival && data.festivalClock < festival.festivalClock) {
    throw new HttpError(400, 'Festival clock can only be advanced to a later date and time.');
  }
  if (festival && festival.startDate !== data.startDate) {
    const invalidEvent = events.find((event) => {
      const record = typeof event.toObject === 'function' ? event.toObject() : event;
      return !schemas.event.safeParse(record).success ||
        (record.eventDate && !isEventDateInFestival(record.eventDate, data.startDate));
    });
    if (invalidEvent) {
      throw new HttpError(409, 'Festival dates cannot change because an existing event has invalid details or schedule.');
    }
  }
}

export async function createInitialFestivalSettings(data) {
  return withFestivalMutationLock(async () => {
    if (await getFestival()) {
      throw new HttpError(409, 'Festival settings already exist; the initial configuration was not overwritten.');
    }
    validateFestivalDates(data);
    validateClockPrecision(data.festivalClock);
    const festival = new Festival({
      ...data,
      profileId: `UTF-${data.startDate.slice(0, 4)}`,
      datesLocked: false
    });
    await festival.save();
    return festival;
  });
}

export async function updateFestivalSettings(data) {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const events = festival && festival.startDate !== data.startDate ? await Event.find() : [];
    validateFestivalSettingsChange(data, festival, events);
    const updated = festival
      ? Object.assign(festival, data)
      : new Festival({ ...data, profileId: `UTF-${data.startDate.slice(0, 4)}` });
    await updated.save();
    await processFestivalLifecycleAtClock(updated.festivalClock, { lock: false });
    return updated;
  });
}
