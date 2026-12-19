import Event from '../models/Event.js';
import Notification from '../models/Notification.js';
import Registration from '../models/Registration.js';
import Team from '../models/Team.js';
import TeamInvitation from '../models/TeamInvitation.js';
import User from '../models/User.js';
import { schemas } from '../utils/validationSchemas.js';
import HttpError from '../utils/HttpError.js';

function inSession(query, session) {
  return session ? query.session(session) : query;
}

export async function createNotification(input, { session } = {}) {
  const data = schemas.notificationCreate.parse({
    ...input,
    recipientId: String(input.recipientId),
    ...(input.eventId ? { eventId: String(input.eventId) } : {}),
    ...(input.registrationId ? { registrationId: String(input.registrationId) } : {}),
    ...(input.teamId ? { teamId: String(input.teamId) } : {}),
    ...(input.invitationId ? { invitationId: String(input.invitationId) } : {})
  });
  const [recipient, event, registration, team, invitation] = await Promise.all([
    inSession(User.findById(data.recipientId).select('_id'), session),
    data.eventId ? inSession(Event.findById(data.eventId).select('_id'), session) : null,
    data.registrationId ? inSession(Registration.findById(data.registrationId).select('event team'), session) : null,
    data.teamId ? inSession(Team.findById(data.teamId).select('event'), session) : null,
    data.invitationId ? inSession(TeamInvitation.findById(data.invitationId).select('event team recipient'), session) : null
  ]);
  if (!recipient) throw new HttpError(404, 'Notification recipient not found.');
  if (data.eventId && !event) throw new HttpError(404, 'Notification event not found.');
  if (data.registrationId && !registration) throw new HttpError(404, 'Notification registration not found.');
  if (data.teamId && !team) throw new HttpError(404, 'Notification team not found.');
  if (data.invitationId && !invitation) throw new HttpError(404, 'Notification invitation not found.');
  if (event && registration && String(event._id) !== String(registration.event)) {
    throw new HttpError(400, 'Notification event does not match the registration.');
  }
  if (event && team && String(event._id) !== String(team.event)) {
    throw new HttpError(400, 'Notification event does not match the team.');
  }
  if (team && registration?.team && String(team._id) !== String(registration.team)) {
    throw new HttpError(400, 'Notification team does not match the registration.');
  }
  if (event && invitation && String(event._id) !== String(invitation.event)) {
    throw new HttpError(400, 'Notification event does not match the invitation.');
  }
  if (team && invitation && String(team._id) !== String(invitation.team)) {
    throw new HttpError(400, 'Notification team does not match the invitation.');
  }

  const notificationData = {
    recipient: data.recipientId,
    notificationType: data.notificationType,
    title: data.title,
    message: data.message,
    ...(data.dedupeKey ? { dedupeKey: data.dedupeKey } : {}),
    ...(data.eventId ? { event: data.eventId } : {}),
    ...(data.registrationId ? { registration: data.registrationId } : {}),
    ...(data.teamId ? { team: data.teamId } : {}),
    ...(data.invitationId ? { invitation: data.invitationId } : {})
  };
  if (!data.dedupeKey) {
    const notification = new Notification(notificationData);
    await notification.save(session ? { session } : undefined);
    notification.$locals.createdByRequest = true;
    return notification;
  }

  const existing = await inSession(Notification.findOne({ dedupeKey: data.dedupeKey }), session);
  if (existing) {
    existing.$locals.createdByRequest = false;
    return existing;
  }

  try {
    const notification = new Notification(notificationData);
    await notification.save(session ? { session } : undefined);
    notification.$locals.createdByRequest = true;
    return notification;
  } catch (error) {
    if (error.code !== 11000) throw error;
    const notification = await inSession(Notification.findOne({ dedupeKey: data.dedupeKey }), session);
    if (notification) notification.$locals.createdByRequest = false;
    return notification;
  }
}

export async function listNotificationsForUser(userId, {
  unreadOnly = false,
  readOnly = false,
  limit = 20,
  page = 1
} = {}) {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 20)));
  const safePage = Math.max(1, Math.trunc(Number(page) || 1));
  return Notification.find({
    recipient: userId,
    ...(unreadOnly === true ? { isRead: false } : {}),
    ...(readOnly === true ? { isRead: true } : {})
  }).sort({ createdAt: -1, _id: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit)
    .populate('event', 'code title')
    .populate('team', 'name code')
    .populate('invitation', 'status');
}

export async function getUnreadNotificationCount(userId) {
  return Notification.countDocuments({ recipient: userId, isRead: false });
}

export async function markNotificationRead(notificationId, userId) {
  const notification = await Notification.findOneAndUpdate(
    { _id: notificationId, recipient: userId, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
    { returnDocument: 'after', runValidators: true }
  );
  if (notification) return notification;
  const existing = await Notification.findOne({ _id: notificationId, recipient: userId });
  if (!existing) throw new HttpError(404, 'Notification not found.');
  return existing;
}

export async function markAllNotificationsRead(userId) {
  const readAt = new Date();
  const result = await Notification.updateMany(
    { recipient: userId, isRead: false },
    { $set: { isRead: true, readAt } }
  );
  return { modifiedCount: result.modifiedCount, readAt };
}
