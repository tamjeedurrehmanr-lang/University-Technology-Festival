import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import useAuth from '../../hooks/useAuth.js';
import {
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead
} from '../../services/notificationService.js';
import { errorMessage } from '../../services/api.js';
import { formatDate } from '../../utils/format.js';

function notificationPath(notification) {
  if (notification.invitation || notification.team) return '/participant';
  return notification.event?._id ? `/events/${notification.event._id}` : '/participant';
}

export default function NotificationCenter() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const refreshCount = useCallback(async () => {
    if (!user) return;
    try {
      setUnreadCount(await getUnreadNotificationCount());
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [user]);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await getNotifications({ page: 1, limit: 8 });
      setNotifications(result.notifications);
      setUnreadCount(result.pagination.unreadCount);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      setNotifications([]);
      setOpen(false);
      return undefined;
    }
    refreshCount();
    const timer = window.setInterval(refreshCount, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshCount, user]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) loadNotifications();
  };

  const markRead = async (notification) => {
    if (notification.isRead) return;
    try {
      await markNotificationRead(notification._id);
      setNotifications((current) => current.map((item) =>
        item._id === notification._id ? { ...item, isRead: true, readAt: new Date().toISOString() } : item));
      setUnreadCount((current) => Math.max(0, current - 1));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  const markAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((current) => current.map((item) => ({ ...item, isRead: true })));
      setUnreadCount(0);
      setError('');
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  if (!user) return null;

  return (
    <div className="notification-center">
      <button
        className="notification-trigger"
        type="button"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        onClick={toggle}
      >
        <Bell size={18} />
        {unreadCount > 0 && <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
      {open && (
        <section className="notification-popover" aria-label="Notifications">
          <div className="notification-popover-heading">
            <div><strong>Notifications</strong><small>{unreadCount} unread</small></div>
            <button type="button" className="text-button" disabled={!unreadCount} onClick={markAllRead}>
              <CheckCheck size={15} /> Mark all read
            </button>
          </div>
          {error && <p className="notification-error" role="alert">{error}</p>}
          {loading ? <p className="notification-empty">Loading notifications…</p> : notifications.length ? (
            <ul className="notification-list">
              {notifications.map((notification) => (
                <li className={notification.isRead ? 'notification-read' : 'notification-unread'} key={notification._id}>
                  <Link to={notificationPath(notification)} onClick={() => { markRead(notification); setOpen(false); }}>
                    <span className="notification-title">{notification.title}</span>
                    <span className="notification-message">{notification.message}</span>
                    <small>{formatDate(notification.createdAt)} · {notification.event?.code || notification.team?.code || 'Festival update'}</small>
                  </Link>
                  <ExternalLink size={14} aria-hidden="true" />
                </li>
              ))}
            </ul>
          ) : <p className="notification-empty">You have no notifications yet.</p>}
          <Link className="notification-dashboard-link" to="/participant" onClick={() => setOpen(false)}>
            View your dashboard
          </Link>
        </section>
      )}
    </div>
  );
}
