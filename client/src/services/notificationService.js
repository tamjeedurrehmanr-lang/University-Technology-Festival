import api from './api.js';

export const getNotifications = (params = {}) =>
  api.get('/notifications', { params }).then(({ data }) => data);
export const getUnreadNotificationCount = () =>
  api.get('/notifications/unread-count').then(({ data }) => data.unreadCount);
export const markNotificationRead = (id) =>
  api.patch(`/notifications/${id}/read`).then(({ data }) => data.notification);
export const markAllNotificationsRead = () =>
  api.patch('/notifications/read-all').then(({ data }) => data);
