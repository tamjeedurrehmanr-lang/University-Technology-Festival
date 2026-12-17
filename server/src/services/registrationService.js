import Event from '../models/Event.js';
import Registration from '../models/Registration.js';
import HttpError from '../utils/HttpError.js';
import { eventView } from './eventService.js';
import { runAtomicMutation } from './atomicMutation.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { getFestival } from './festivalService.js';

function registrationView(registration, event, clock) {
  return {
    _id: registration._id,
    registrationStatus: registration.registrationStatus,
    registeredAt: registration.registeredAt,
    cancelledAt: registration.cancelledAt,
    event: eventView(event, clock)
  };
}

function requireFestivalClock(festival) {
  if (!festival) throw new HttpError(409, 'Festival settings must be configured before registering for events.');
  return new Date(festival.festivalClock);
}

function validateRegistrationWindow(event, clock) {
  if (!event || event.status !== 'published') throw new HttpError(404, 'Published event not found.');
  if (clock < event.opensAt) throw new HttpError(409, 'Registration has not opened yet.');
  if (clock >= event.closesAt) throw new HttpError(409, 'Registration has closed.');
}

function duplicateRegistrationError(error) {
  if (error.code === 11000) throw new HttpError(409, 'You have already registered for this event.');
  throw error;
}

function applySession(query, session) {
  return session ? query.session(session) : query;
}

async function loadEvent(eventId, session) {
  return applySession(Event.findById(eventId).populate('organizer', 'name'), session);
}

export async function getEventRegistration(eventId, userId) {
  const festival = await getFestival();
  const clock = requireFestivalClock(festival);
  const event = await Event.findOne({ _id: eventId, status: 'published' }).populate('organizer', 'name');
  if (!event) throw new HttpError(404, 'Published event not found.');
  const registration = await Registration.findOne({ user: userId, event: eventId });
  const eventInfo = eventView(event, clock);
  const canCancel = registration?.registrationStatus === 'Registered' && clock < event.closesAt;
  return {
    registration: registration ? registrationView(registration, event, clock) : null,
    event: eventInfo,
    canRegister: !registration && eventInfo.state === 'Open' && eventInfo.availableSeats > 0,
    canCancel
  };
}

export async function listMyRegistrations(userId) {
  const festival = await getFestival();
  const clock = festival?.festivalClock || new Date(0);
  const registrations = await Registration.find({ user: userId })
    .sort({ registeredAt: -1, createdAt: -1 })
    .populate({ path: 'event', populate: { path: 'organizer', select: 'name' } });
  return registrations
    .filter((registration) => registration.event)
    .map((registration) => registrationView(registration, registration.event, clock));
}

export async function registerForEvent(eventId, userId) {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireFestivalClock(festival);
    const currentEvent = await Event.findOne({ _id: eventId, status: 'published' });
    validateRegistrationWindow(currentEvent, clock);

    const existing = await Registration.findOne({ user: userId, event: eventId });
    if (existing) {
      throw new HttpError(409, existing.registrationStatus === 'Cancelled'
        ? 'This registration was cancelled and cannot be reactivated.'
        : 'You have already registered for this event.');
    }

    const state = {
      eventId: null,
      registrationId: null,
      eventIncremented: false,
      registrationWriteAttempted: false
    };

    try {
      return await runAtomicMutation({
        mutate: async (session) => {
          let registrationQuery = Registration.findOne({ user: userId, event: eventId });
          registrationQuery = applySession(registrationQuery, session);
          if (await registrationQuery) throw new HttpError(409, 'You have already registered for this event.');

          const eventQuery = Event.findOneAndUpdate({
            _id: eventId,
            status: 'published',
            opensAt: { $lte: clock },
            closesAt: { $gt: clock },
            $expr: { $lt: [{ $ifNull: ['$registeredCount', 0] }, '$capacity'] }
          }, { $inc: { registeredCount: 1 } }, {
            returnDocument: 'after',
            ...(session ? { session } : {})
          }).populate('organizer', 'name');
          const event = await eventQuery;
          if (!event) {
            const latest = await loadEvent(eventId, session);
            validateRegistrationWindow(latest, clock);
            if (Number(latest.registeredCount || 0) >= latest.capacity) {
              throw new HttpError(409, 'This event is full.');
            }
            throw new HttpError(409, 'Registration could not be completed. Please try again.');
          }

          state.eventId = event._id;
          state.eventIncremented = true;
          const registration = new Registration({
            user: userId,
            event: event._id,
            registrationStatus: 'Registered',
            registeredAt: clock,
            cancelledAt: null
          });
          state.registrationId = registration._id;
          state.registrationWriteAttempted = true;
          await registration.save(session ? { session } : undefined);
          return {
            registration: registrationView(registration, event, clock),
            event: eventView(event, clock)
          };
        },
        rollback: async () => {
          if (state.registrationWriteAttempted) {
            await Registration.deleteOne({ _id: state.registrationId });
          }
          if (state.eventIncremented) {
            const result = await Event.updateOne(
              { _id: state.eventId, registeredCount: { $gt: 0 } },
              { $inc: { registeredCount: -1 } }
            );
            if (result.matchedCount !== 1) throw new Error('The event seat count could not be restored.');
          }
        }
      });
    } catch (error) {
      duplicateRegistrationError(error);
    }
  });
}

export async function cancelEventRegistration(eventId, userId) {
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireFestivalClock(festival);
    const currentRegistration = await Registration.findOne({ user: userId, event: eventId });
    if (!currentRegistration) throw new HttpError(404, 'You are not registered for this event.');
    if (currentRegistration.registrationStatus === 'Cancelled') {
      throw new HttpError(409, 'This registration has already been cancelled.');
    }

    const currentEvent = await Event.findById(eventId);
    if (!currentEvent) throw new HttpError(404, 'Event not found.');
    if (clock >= currentEvent.closesAt) {
      throw new HttpError(409, 'Registration cancellation is no longer available because the cancellation deadline has passed.');
    }

    const state = {
      registrationId: currentRegistration._id,
      eventId: currentEvent._id,
      previousCancelledAt: currentRegistration.cancelledAt,
      registrationUpdated: false,
      eventDecremented: false
    };

    return runAtomicMutation({
      mutate: async (session) => {
        let registrationQuery = Registration.findOne({
          _id: currentRegistration._id,
          registrationStatus: 'Registered'
        });
        registrationQuery = applySession(registrationQuery, session);
        const registration = await registrationQuery;
        if (!registration) throw new HttpError(409, 'This registration has already been cancelled.');

        const event = await loadEvent(eventId, session);
        if (!event) throw new HttpError(404, 'Event not found.');
        if (clock >= event.closesAt) {
          throw new HttpError(409, 'Registration cancellation is no longer available because the cancellation deadline has passed.');
        }

        registration.registrationStatus = 'Cancelled';
        registration.cancelledAt = clock;
        state.registrationUpdated = true;
        await registration.save(session ? { session } : undefined);

        const eventUpdate = Event.findOneAndUpdate(
          { _id: eventId, registeredCount: { $gt: 0 } },
          { $inc: { registeredCount: -1 } },
          { returnDocument: 'after', ...(session ? { session } : {}) }
        ).populate('organizer', 'name');
        const updatedEvent = await eventUpdate;
        if (!updatedEvent) throw new HttpError(409, 'The event seat count is inconsistent; cancellation was not completed.');
        state.eventDecremented = true;
        return {
          registration: registrationView(registration, updatedEvent, clock),
          event: eventView(updatedEvent, clock)
        };
      },
      rollback: async () => {
        if (state.eventDecremented) {
          const result = await Event.updateOne(
            { _id: state.eventId },
            { $inc: { registeredCount: 1 } }
          );
          if (result.matchedCount !== 1) throw new Error('The event seat count could not be restored.');
        }
        if (state.registrationUpdated) {
          const result = await Registration.updateOne(
            { _id: state.registrationId, registrationStatus: 'Cancelled' },
            { $set: { registrationStatus: 'Registered', cancelledAt: state.previousCancelledAt } }
          );
          if (result.matchedCount !== 1) {
            const current = await Registration.findById(state.registrationId);
            if (!current || current.registrationStatus !== 'Registered') {
              throw new Error('The registration could not be restored.');
            }
          }
        }
      }
    });
  });
}
