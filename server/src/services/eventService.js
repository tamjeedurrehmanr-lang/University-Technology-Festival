import Event from '../models/Event.js';
import Festival from '../models/Festival.js';
import Registration from '../models/Registration.js';
import HttpError from '../utils/HttpError.js';
import { assertWorkshopOverlap, eventState, isEventDateInFestival } from '../utils/festival.js';
import { schemas } from '../utils/validationSchemas.js';
import {
  getRegistrationCountsByEvent,
  getRegistrationCountsForEvent
} from './registrationStatsService.js';
import { runAtomicMutation } from './atomicMutation.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { getFestival } from './festivalService.js';

export function eventView(event, clock, registrationCounts = {}) {
  const value = event.toObject();
  const registeredCount = Number(registrationCounts.confirmedCount || 0);
  const waitingListCount = Number(registrationCounts.waitingListCount || 0);
  return {
    ...value,
    registeredCount,
    confirmedRegistrationCount: registeredCount,
    waitingListCount,
    waitingListSize: waitingListCount,
    registrationHistoryCount: Number(registrationCounts.registrationHistoryCount || 0),
    availableSeats: Number(value.capacity) - registeredCount,
    organizerName: event.organizer?.name || 'Festival Organizer',
    state: eventState(event, clock)
  };
}

export async function eventViewWithRegistrationCounts(event, clock, session) {
  if (!event) return null;
  const counts = await getRegistrationCountsForEvent(event._id, session);
  return eventView(event, clock, counts);
}

async function eventViewsWithRegistrationCounts(events, clock) {
  const countsByEvent = await getRegistrationCountsByEvent(events.map((event) => event._id));
  return events.map((event) => eventView(
    event,
    clock,
    countsByEvent.get(String(event._id))
  ));
}

function festivalDateRangeText(startDate) {
  const lastDate = new Date(`${startDate}T00:00:00.000Z`);
  lastDate.setUTCDate(lastDate.getUTCDate() + 2);
  return `${startDate} through ${lastDate.toISOString().slice(0, 10)}`;
}

async function checkWorkshopOverlap(data, excludeId, session) {
  if (data.format !== 'Workshop') return;
  let query = Event.find({
    format: 'Workshop',
    status: 'published',
    fee: data.fee,
    ...(excludeId ? { _id: { $ne: excludeId } } : {})
  });
  if (session) query = query.session(session);
  const existing = await query.select('opensAt closesAt fee format status organizer');
  assertWorkshopOverlap(data, existing, excludeId);
}

function sameEventValue(field, left, right) {
  if (field === 'opensAt' || field === 'closesAt') {
    return new Date(left).getTime() === new Date(right).getTime();
  }
  return String(left) === String(right);
}

export function prepareEventUpdate(event, changes, festivalClock, festivalStartDate) {
  const current = typeof event.toObject === 'function' ? event.toObject() : event;
  if (changes.code !== undefined && changes.code !== current.code) {
    throw new HttpError(400, 'Event codes are immutable after creation.');
  }
  const data = schemas.event.parse({ ...current, ...changes });
  if (data.eventDate && !festivalStartDate) {
    throw new HttpError(409, 'Festival settings must be configured before scheduling an event.');
  }
  if (data.eventDate && festivalStartDate && !isEventDateInFestival(data.eventDate, festivalStartDate)) {
    throw new HttpError(400, `Event date must fall within the festival dates (${festivalDateRangeText(festivalStartDate)}).`);
  }
  const opened = current.status === 'published' &&
    festivalClock &&
    new Date(festivalClock) >= new Date(current.opensAt);

  if (opened) {
    const disallowed = [
      'format', 'capacity', 'fee', 'eventDate', 'eventStartTime', 'eventEndTime',
      'venue', 'imageUrl', 'opensAt', 'closesAt'
    ]
      .filter((key) => changes[key] !== undefined && !sameEventValue(key, changes[key], current[key]));
    if (disallowed.length) {
      throw new HttpError(409, 'After a published event opens, only its title and description may be edited.');
    }
    return { data, opened: true };
  }

  if (current.status === 'published' && festivalClock && new Date(data.opensAt) <= new Date(festivalClock)) {
    throw new HttpError(409, 'A published event must remain scheduled to open after the festival clock.');
  }
  return { data, opened: false };
}

export async function listPublicEvents(filters) {
  const festival = await getFestival();
  const clock = festival?.festivalClock || new Date(0);
  const documents = await Event.find({ status: 'published' }).populate('organizer', 'name');
  const search = String(filters.search || '').trim().toLocaleLowerCase();
  const views = await eventViewsWithRegistrationCounts(documents, clock);
  const events = views.filter((event) => {
    const matchesSearch = !search || event.title.toLocaleLowerCase().includes(search);
    return matchesSearch &&
      (!filters.format || event.format === filters.format) &&
      (!filters.state || event.state === filters.state);
  });
  if (filters.sort === 'fee') {
    const direction = filters.order === 'desc' ? -1 : 1;
    events.sort((a, b) => direction * (a.fee - b.fee) || b.code.localeCompare(a.code));
  } else if (filters.sort === 'closing') {
    const direction = filters.order === 'desc' ? -1 : 1;
    events.sort((a, b) => direction * (new Date(a.closesAt) - new Date(b.closesAt)) || b.code.localeCompare(a.code));
  } else {
    const rank = { Closed: 0, Open: 1, Upcoming: 2 };
    events.sort((a, b) => rank[a.state] - rank[b.state] ||
      new Date(a.closesAt) - new Date(b.closesAt) || b.code.localeCompare(a.code));
  }
  return { count: events.length, events };
}

export async function getPublicEvent(id) {
  const festival = await getFestival();
  const event = await Event.findOne({ _id: id, status: 'published' }).populate('organizer', 'name');
  return event ? eventViewWithRegistrationCounts(event, festival?.festivalClock || new Date(0)) : null;
}

export async function listParticipantEvents() {
  const festival = await getFestival();
  const events = await Event.find({ status: 'published' }).sort({ closesAt: 1 }).populate('organizer', 'name');
  return {
    festival,
    events: await eventViewsWithRegistrationCounts(events, festival?.festivalClock || new Date(0))
  };
}

export async function listOrganizerEvents(organizerId, search = '') {
  const festival = await getFestival();
  const query = String(search || '').trim().toLocaleLowerCase();
  const events = await Event.find({ organizer: organizerId }).sort({ createdAt: -1 });
  const filteredEvents = events.filter((event) =>
    !query || event.title.toLocaleLowerCase().includes(query) || event.code.toLocaleLowerCase().includes(query)
  );
  return eventViewsWithRegistrationCounts(filteredEvents, festival?.festivalClock || new Date(0));
}

export async function createOrganizerEvent(data, organizerId) {
  const festival = await getFestival();
  if (!festival) throw new HttpError(409, 'Festival settings must be configured by an Admin before events can be created.');
  const eventData = schemas.eventCreate.parse(data);
  if (!isEventDateInFestival(eventData.eventDate, festival.startDate)) {
    throw new HttpError(400, `Event date must fall within the festival dates (${festivalDateRangeText(festival.startDate)}).`);
  }
  const event = await Event.create({ ...eventData, organizer: organizerId, status: 'draft' });
  return eventView(event, festival.festivalClock);
}

export async function updateOrganizerEvent(id, organizerId, changes) {
  return withFestivalMutationLock(async () => {
    const event = await Event.findOne({ _id: id, organizer: organizerId });
    if (!event) throw new HttpError(404, 'Owned event not found.');
    const festival = await getFestival();
    const { data, opened } = prepareEventUpdate(event, changes, festival?.festivalClock, festival?.startDate);
    const { confirmedCount } = await getRegistrationCountsForEvent(event._id);
    if (data.capacity < confirmedCount) {
      throw new HttpError(409, 'Event capacity cannot be lower than the number of registered participants.');
    }
    if (opened) {
      event.title = data.title;
      event.description = data.description;
    } else {
      if (event.status === 'published' && data.format === 'Workshop') {
        await checkWorkshopOverlap(data, event.id);
      }
      Object.assign(event, data);
    }
    await event.save();
    return eventViewWithRegistrationCounts(event, festival?.festivalClock || new Date(0));
  });
}

export async function deleteOrganizerEvent(id, organizerId) {
  return withFestivalMutationLock(async () => {
    const event = await Event.findOne({ _id: id, organizer: organizerId });
    if (!event) throw new HttpError(404, 'Owned event not found.');

    if (await Registration.exists({ event: event._id })) {
      throw new HttpError(409, 'Events with registration history cannot be deleted.');
    }

    if (event.status === 'published') {
      const festival = await getFestival();
      if (!festival) throw new HttpError(409, 'Festival settings must be configured before deleting a published event.');
      if (festival.festivalClock >= event.opensAt) {
        throw new HttpError(409, 'Published events can only be deleted before registration opens.');
      }
    }

    const result = await Event.deleteOne({ _id: event._id, organizer: organizerId });
    if (result.deletedCount !== 1) throw new HttpError(404, 'Owned event not found.');
    return { eventId: event.id };
  });
}

async function publishEventRecord(id, ownerFilter) {
  return withFestivalMutationLock(async () => {
    const state = {
      eventId: null,
      festivalId: null,
      previousEvent: null,
      previousFestival: null,
      eventWriteAttempted: false,
      festivalWriteAttempted: false
    };
    return runAtomicMutation({
      mutate: async (session) => {
        let eventQuery = Event.findOne({ _id: id, ...ownerFilter });
        if (session) eventQuery = eventQuery.session(session);
        const event = await eventQuery;
        if (!event) throw new HttpError(404, 'Owned event not found.');

        let festivalQuery = getFestival();
        if (session) festivalQuery = festivalQuery.session(session);
        const festival = await festivalQuery;
        if (!festival) throw new HttpError(409, 'Configure festival settings before publishing events.');
        if (festival.festivalClock >= event.opensAt) {
          throw new HttpError(409, 'An event can only be published before registration opens. Move its opening time later than the stored festival clock.');
        }

        state.eventId = event._id;
        state.festivalId = festival._id;
        state.previousEvent = event.toObject();
        state.previousFestival = festival.toObject();
        if (event.status !== 'published') {
          await checkWorkshopOverlap(event, event.id, session);
          event.status = 'published';
          state.eventWriteAttempted = true;
          if (session) await event.save({ session });
          else await event.save();
        }
        if (!festival.datesLocked) {
          festival.datesLocked = true;
          state.festivalWriteAttempted = true;
          if (session) await festival.save({ session });
          else await festival.save();
        }
        return eventViewWithRegistrationCounts(event, festival.festivalClock, session);
      },
      rollback: async () => {
        if (state.eventWriteAttempted) {
          const result = await Event.collection.replaceOne(
            { _id: state.eventId },
            state.previousEvent
          );
          if (result.matchedCount !== 1) throw new Error('The previous event record could not be restored.');
        }
        if (state.festivalWriteAttempted) {
          const result = await Festival.collection.replaceOne(
            { _id: state.festivalId },
            state.previousFestival
          );
          if (result.matchedCount !== 1) throw new Error('The previous festival record could not be restored.');
        }
      }
    });
  });
}

export function publishOrganizerEvent(id, organizerId) {
  return publishEventRecord(id, { organizer: organizerId });
}

export function publishAdminEvent(id) {
  return publishEventRecord(id, {});
}

export async function unpublishOrganizerEvent(id, organizerId) {
  return withFestivalMutationLock(async () => {
    const event = await Event.findOne({ _id: id, organizer: organizerId });
    if (!event) throw new HttpError(404, 'Owned event not found.');
    const festival = await getFestival();
    if (festival && festival.festivalClock >= event.opensAt) {
      throw new HttpError(409, 'An event can only be unpublished before registration opens.');
    }
    event.status = 'draft';
    await event.save();
    return eventViewWithRegistrationCounts(event, festival?.festivalClock || new Date(0));
  });
}

export async function listAdminEvents() {
  const festival = await getFestival();
  const events = await Event.find().sort({ createdAt: -1 }).populate('organizer', 'name');
  return eventViewsWithRegistrationCounts(events, festival?.festivalClock || new Date(0));
}
