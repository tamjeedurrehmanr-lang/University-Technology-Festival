import mongoose from 'mongoose';
import Event from '../models/Event.js';
import Registration from '../models/Registration.js';
import Notification from '../models/Notification.js';
import User from '../models/User.js';
import HttpError from '../utils/HttpError.js';
import { eventView, eventViewWithRegistrationCounts } from './eventService.js';
import { withFestivalMutationLock } from './festivalMutationLock.js';
import { getFestival } from './festivalService.js';
import { runAtomicMutation } from './atomicMutation.js';
import { createNotification } from './notificationService.js';
import { promoteEventWaitlistLocked } from './registrationLifecycleService.js';
import { ensureInvoice } from './financialService.js';
import Invoice from '../models/Invoice.js';
import PaymentSubmission from '../models/PaymentSubmission.js';
import { roundHalfUp } from './financialService.js';
import {
  getConfirmedEntryUsage,
  getRegistrationCountsByEvent,
  getRegistrationCountsForEvent
} from './registrationStatsService.js';

function registrationView(registration, eventInfo) {
  const status = registration.status || (registration.registrationStatus === 'Registered' ? 'Confirmed' : 'Withdrawn');
  const captain = registration.originalCaptain;
  return {
    _id: registration._id,
    registrationStatus: status === 'Confirmed' ? 'Registered' : status === 'Withdrawn' ? 'Cancelled' : status,
    status,
    entryType: registration.entryType || 'Individual',
    submittedAt: registration.submittedAt || registration.registeredAt,
    confirmedAt: registration.confirmedAt || null,
    withdrawnAt: registration.withdrawnAt || registration.cancelledAt || null,
    eventCodeSnapshot: registration.eventCodeSnapshot || eventInfo?.code || null,
    divisionSnapshot: registration.divisionSnapshot || null,
    team: registration.team && typeof registration.team === 'object'
      ? { _id: registration.team._id, name: registration.team.name, code: registration.team.code }
      : registration.team || null,
    originalCaptain: captain && typeof captain === 'object'
      ? { _id: captain._id, name: captain.name }
      : captain || null,
    originalTeamRoster: (registration.originalTeamRoster || []).map((member) => ({
      participantId: member.participant?._id || member.participant,
      name: member.name,
      university: member.university,
      division: member.division
    })),
    registeredAt: registration.submittedAt || registration.registeredAt,
    cancelledAt: registration.withdrawnAt || registration.cancelledAt,
    event: eventInfo
  };
}

function userEventFilter(eventId, userId) {
  return {
    event: eventId,
    $or: [
      { participant: userId },
      { user: userId },
      { 'originalTeamRoster.participant': userId }
    ]
  };
}

function activeRegistrationFilter(eventId, userId) {
  return {
    event: eventId,
    $or: [
      { participant: userId, status: { $in: ['Confirmed', 'Waiting List'] } },
      { 'originalTeamRoster.participant': userId, status: { $in: ['Confirmed', 'Waiting List'] } },
      { user: userId, status: { $exists: false }, registrationStatus: 'Registered' }
    ]
  };
}

function requireFestivalClock(festival) {
  if (!festival) throw new HttpError(409, 'Festival settings must be configured before registering for events.');
  return new Date(festival.festivalClock);
}

function validateEventId(eventId) {
  if (!mongoose.isValidObjectId(eventId)) throw new HttpError(400, 'Invalid event ID.');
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

export async function getEventRegistration(eventId, userId) {
  validateEventId(eventId);
  const festival = await getFestival();
  const clock = requireFestivalClock(festival);
  const event = await Event.findOne({ _id: eventId, status: 'published' }).populate('organizer', 'name');
  if (!event) throw new HttpError(404, 'Published event not found.');
  const [registration, activeRegistration, allowance, counts] = await Promise.all([
    Registration.findOne(userEventFilter(eventId, userId))
      .sort({ submittedAt: -1, registeredAt: -1, createdAt: -1 })
      .populate('team', 'name code status')
      .populate('originalCaptain', 'name'),
    Registration.findOne(activeRegistrationFilter(eventId, userId)).select('_id status entryType'),
    getConfirmedEntryUsage(userId),
    getRegistrationCountsForEvent(event._id)
  ]);
  const eventInfo = eventView(event, clock, counts);
  const canCancel = event.format === 'Workshop'
    && Boolean(activeRegistration)
    && (!activeRegistration.entryType || activeRegistration.entryType === 'Individual')
    && clock < event.closesAt;
  return {
    registration: registration ? registrationView(registration, eventInfo) : null,
    event: eventInfo,
    canRegister: event.format === 'Workshop' && !activeRegistration && eventInfo.state === 'Open',
    canCancel,
    allowance
  };
}

export async function listMyRegistrations(userId) {
  const festival = await getFestival();
  const clock = festival?.festivalClock || new Date(0);
  const registrations = await Registration.find({
    $or: [
      { participant: userId },
      { user: userId },
      { 'originalTeamRoster.participant': userId }
    ]
  })
    .sort({ submittedAt: -1, registeredAt: -1, createdAt: -1 })
    .populate({ path: 'event', populate: { path: 'organizer', select: 'name' } })
    .populate('team', 'name code status')
    .populate('originalCaptain', 'name');
  const validRegistrations = registrations.filter((registration) => registration.event);
  const countsByEvent = await getRegistrationCountsByEvent(
    validRegistrations.map((registration) => registration.event._id)
  );
  return validRegistrations.map((registration) => registrationView(
    registration,
    eventView(registration.event, clock, countsByEvent.get(String(registration.event._id)))
  ));
}

export async function registerForEvent(eventId, userId) {
  validateEventId(eventId);
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireFestivalClock(festival);
    const currentEvent = await Event.findOne({ _id: eventId, status: 'published' })
      .populate('organizer', 'name');
    validateRegistrationWindow(currentEvent, clock);
    if (currentEvent.format !== 'Workshop') {
      throw new HttpError(400, 'Individual registrations are only available for Workshop events.');
    }

    const existing = await Registration.findOne(activeRegistrationFilter(eventId, userId));
    if (existing) {
      throw new HttpError(409, 'You have already registered for this event.');
    }
    const participant = await User.findOne({
      _id: userId,
      role: 'Participant',
      status: { $in: ['Active', null] }
    });
    if (!participant) throw new HttpError(404, 'Active Participant account not found.');
    if (!['A', 'B', 'C'].includes(participant.division)) {
      throw new HttpError(400, 'A valid division is required before registering.');
    }

    const [counts, allowance] = await Promise.all([
      getRegistrationCountsForEvent(currentEvent._id),
      getConfirmedEntryUsage(userId)
    ]);
    const status = counts.confirmedCount < currentEvent.capacity && allowance.remaining > 0
      ? 'Confirmed'
      : 'Waiting List';
    const submittedAt = new Date();
    const mutationState = { registrationId: null, notificationKey: null };
    try {
      const registration = await runAtomicMutation({
        mutate: async (session) => {
          const created = new Registration({
            user: userId,
            event: currentEvent._id,
            participant: userId,
            eventCodeSnapshot: currentEvent.code,
            entryType: 'Individual',
            divisionSnapshot: participant.division,
            submittedAt,
            confirmedAt: status === 'Confirmed' ? submittedAt : null,
            status,
            activeEntry: true,
            legacyEntry: false,
            ...(status === 'Confirmed' ? { registrationStatus: 'Registered' } : {}),
            registeredAt: submittedAt,
            cancelledAt: null
          });
          await created.save(session ? { session } : undefined);
          mutationState.registrationId = created._id;
          const notification = await createNotification({
            recipientId: userId,
            notificationType: status === 'Confirmed' ? 'RegistrationConfirmed' : 'WaitingListJoined',
            title: status === 'Confirmed' ? 'Workshop registration confirmed' : 'Added to the waiting list',
            message: status === 'Confirmed'
              ? `Your registration for ${currentEvent.title} is confirmed.`
              : `You have joined the waiting list for ${currentEvent.title}.`,
            dedupeKey: `registration:${created._id}:${status === 'Confirmed' ? 'confirmed' : 'waiting'}:${userId}`,
            eventId: currentEvent._id,
            registrationId: created._id
          }, { session });
          if (notification?.$locals?.createdByRequest) {
            mutationState.notificationKey = notification.dedupeKey;
          }
          return created;
        },
        rollback: async () => {
          if (mutationState.registrationId) {
            await Registration.deleteOne({ _id: mutationState.registrationId });
          }
          if (mutationState.notificationKey) {
            await Notification.deleteOne({
              dedupeKey: mutationState.notificationKey
            });
          }
        }
      });
      const [eventInfo, updatedAllowance] = await Promise.all([
        eventViewWithRegistrationCounts(currentEvent, clock),
        getConfirmedEntryUsage(userId)
      ]);
      await ensureInvoice(registration);
      return {
        registration: registrationView(registration, eventInfo),
        event: eventInfo,
        allowance: updatedAllowance,
        canRegister: false,
        canCancel: clock < currentEvent.closesAt,
        message: status === 'Confirmed'
          ? 'Your Workshop registration is confirmed.'
          : 'The Workshop is full or your confirmed-entry allowance is used. You have joined the waiting list.'
      };
    } catch (error) {
      duplicateRegistrationError(error);
    }
  }, { waitForLock: true });
}

export async function cancelEventRegistration(eventId, userId) {
  validateEventId(eventId);
  return withFestivalMutationLock(async () => {
    const festival = await getFestival();
    const clock = requireFestivalClock(festival);
    const currentEvent = await Event.findById(eventId).populate('organizer', 'name');
    if (!currentEvent) throw new HttpError(404, 'Event not found.');
    if (currentEvent.format !== 'Workshop') {
      throw new HttpError(400, 'Only individual Workshop registrations can be withdrawn in this phase.');
    }

    const registration = await Registration.findOne({
      $and: [
        activeRegistrationFilter(eventId, userId),
        { $or: [{ entryType: 'Individual' }, { entryType: { $exists: false } }] }
      ]
    });
    if (!registration) {
      const history = await Registration.findOne(userEventFilter(eventId, userId));
      if (history) throw new HttpError(409, 'This registration has already been withdrawn.');
      throw new HttpError(404, 'You are not registered for this Workshop.');
    }
    if (clock >= currentEvent.closesAt) {
      throw new HttpError(409, 'Registration withdrawal is no longer available because registration has closed.');
    }

    const withdrawnAt = new Date();
    const notificationKey = `registration:${registration._id}:withdrawn:${userId}`;
    const mutationState = { notificationCreated: false };
    const updatedRegistration = await runAtomicMutation({
      mutate: async (session) => {
        const updated = await Registration.findOneAndUpdate({
          _id: registration._id,
          $or: [{ status: { $in: ['Confirmed', 'Waiting List'] } }, { status: { $exists: false }, registrationStatus: 'Registered' }]
        }, {
          $set: {
            registrationStatus: 'Cancelled',
            cancelledAt: withdrawnAt,
            status: 'Withdrawn',
            withdrawnAt,
            withdrawnBy: userId,
            activeEntry: false
          }
        }, {
          returnDocument: 'after',
          runValidators: true,
          ...(session ? { session } : {})
        });
        if (!updated) throw new HttpError(409, 'This registration has already been withdrawn.');
        if (registration.status === 'Confirmed') {
          const invoice = await Invoice.findOne({ entry: registration._id });
          if (invoice) {
            const entitlement = roundHalfUp(invoice.verifiedPaymentAmount * 0.90);
            invoice.outstandingBalance = 0;
            invoice.refundEntitlement = entitlement;
            invoice.refundStillDue = Math.max(0, entitlement - invoice.refundPaid);
            invoice.status = invoice.refundStillDue === 0 && invoice.refundEntitlement === 0 ? 'Refunded' : invoice.status;
            await invoice.save();
            await PaymentSubmission.updateMany(
              { entry: registration._id, status: 'Pending' },
              { $set: { status: 'Rejected', rejectionReason: 'Voided because the registration was withdrawn.', decidedAt: withdrawnAt } }
            );
          }
        }
        const notification = await createNotification({
          recipientId: userId,
          notificationType: 'RegistrationWithdrawn',
          title: 'Workshop registration withdrawn',
          message: `Your registration for ${currentEvent.title} has been withdrawn.`,
          dedupeKey: notificationKey,
          eventId: currentEvent._id,
          registrationId: registration._id
        }, { session });
        mutationState.notificationCreated = Boolean(notification?.$locals?.createdByRequest);
        return updated;
      },
      rollback: async () => {
        const set = {
          status: registration.status,
          activeEntry: registration.activeEntry,
          withdrawnAt: registration.withdrawnAt,
          withdrawnBy: registration.withdrawnBy,
          cancelledAt: registration.cancelledAt,
          registrationStatus: registration.registrationStatus
        };
        const unset = {};
        for (const key of Object.keys(set)) {
          if (set[key] === undefined) {
            delete set[key];
            unset[key] = 1;
          }
        }
        await Registration.updateOne(
          { _id: registration._id, status: 'Withdrawn', withdrawnAt },
          { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }
        );
        if (mutationState.notificationCreated) {
          await Notification.deleteOne({ dedupeKey: notificationKey });
        }
      }
    });
    if (!updatedRegistration) {
      throw new HttpError(409, 'This registration has already been withdrawn.');
    }
    let promoted = [];
    let promotionPending = false;
    try {
      promoted = await promoteEventWaitlistLocked(currentEvent, clock);
    } catch (error) {
      promotionPending = true;
      console.error('Waitlist promotion after withdrawal failed; retry during lifecycle processing.', {
        eventId: String(currentEvent._id),
        errorName: error?.name || 'Error'
      });
    }
    const [eventInfo, allowance] = await Promise.all([
      eventViewWithRegistrationCounts(currentEvent, clock),
      getConfirmedEntryUsage(userId)
    ]);
    return {
      registration: registrationView(updatedRegistration, eventInfo),
      event: eventInfo,
      allowance,
      canRegister: eventInfo.state === 'Open',
      canCancel: false,
      promotedCount: promoted.length,
      promotionPending,
      message: promotionPending
        ? 'Your Workshop registration was withdrawn. Waiting-list promotion is pending and will be retried.'
        : 'Your Workshop registration has been withdrawn.'
    };
  }, { waitForLock: true });
}
