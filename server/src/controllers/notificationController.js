import { schemas } from '../utils/validationSchemas.js';
import Notification from '../models/Notification.js';
import {
  getUnreadNotificationCount,
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead
} from '../services/notificationService.js';
import HttpError from '../utils/HttpError.js';

function notificationView(notification) {
  return {
    _id: notification._id,
    notificationType: notification.notificationType,
    title: notification.title,
    message: notification.message,
    event: notification.event ? {
      _id: notification.event._id,
      code: notification.event.code,
      title: notification.event.title
    } : null,
    registration: notification.registration || null,
    invitation: notification.invitation || null,
    team: notification.team ? {
      _id: notification.team._id,
      name: notification.team.name,
      code: notification.team.code
    } : null,
    isRead: notification.isRead,
    readAt: notification.readAt,
    createdAt: notification.createdAt
  };
}

export async function list(req, res) {
  const parsed = schemas.notificationsQuery.safeParse(req.query);
  if (!parsed.success) throw new HttpError(400, 'Invalid notification pagination or filter.');
  const { page, limit, unreadOnly, readOnly } = parsed.data;
  const filterUnread = unreadOnly === 'true';
  const filterRead = readOnly === 'true';
  const [notifications, total, unreadCount] = await Promise.all([
    listNotificationsForUser(req.user.id, {
      page,
      limit,
      unreadOnly: filterUnread,
      readOnly: filterRead
    }),
    Notification.countDocuments({
      recipient: req.user.id,
      ...(filterUnread ? { isRead: false } : {}),
      ...(filterRead ? { isRead: true } : {})
    }),
    getUnreadNotificationCount(req.user.id)
  ]);
  res.json({
    notifications: notifications.map(notificationView),
    pagination: { page, limit, total, unreadCount, hasMore: page * limit < total }
  });
}

export async function unreadCount(req, res) {
  res.json({ unreadCount: await getUnreadNotificationCount(req.user.id) });
}

export async function markRead(req, res) {
  if (!schemas.recordId.safeParse(req.params.notificationId).success) {
    throw new HttpError(400, 'Invalid notification ID.');
  }
  const notification = await markNotificationRead(req.params.notificationId, req.user.id);
  res.json({ notification: notificationView(notification) });
}

export async function markAllRead(req, res) {
  res.json(await markAllNotificationsRead(req.user.id));
}
