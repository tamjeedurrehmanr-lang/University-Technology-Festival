import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import EventCard from '../components/events/EventCard.jsx';
import RegistrationActions from '../components/events/RegistrationActions.jsx';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import Panel from '../components/common/Panel.jsx';
import { getParticipantDashboard } from '../services/eventService.js';
import { getMyTeams, getReceivedTeamInvitations, respondToTeamInvitation } from '../services/teamService.js';
import { getNotifications, markNotificationRead } from '../services/notificationService.js';
import { errorMessage } from '../services/api.js';
import { formatDate, formatEventDay } from '../utils/format.js';

function statusOf(registration) {
  if (registration.status) return registration.status;
  if (registration.registrationStatus === 'Registered') return 'Confirmed';
  if (registration.registrationStatus === 'Cancelled') return 'Withdrawn';
  return registration.registrationStatus;
}

export default function ParticipantDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busyInvitation, setBusyInvitation] = useState('');
  const [message, setMessage] = useState('');

  const reload = useCallback(async () => {
    try {
      const [dashboard, teams, invitations, notificationPage] = await Promise.all([
        getParticipantDashboard(),
        getMyTeams(),
        getReceivedTeamInvitations(),
        getNotifications({ page: 1, limit: 5 })
      ]);
      setData({
        ...dashboard,
        teams,
        invitations,
        notifications: notificationPage.notifications,
        unreadNotificationCount: notificationPage.pagination.unreadCount
      });
      setError('');
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const events = data?.events || [];
  const registrations = data?.registrations || [];
  const confirmedRegistrations = registrations.filter((registration) => statusOf(registration) === 'Confirmed');
  const waitingRegistrations = registrations.filter((registration) => statusOf(registration) === 'Waiting List');
  const activeRegistrations = [...confirmedRegistrations, ...waitingRegistrations];
  const withdrawnRegistrations = registrations.filter((registration) => statusOf(registration) === 'Withdrawn');
  const clock = data?.festival?.festivalClock ? new Date(data.festival.festivalClock) : new Date();
  const upcomingRegistrations = activeRegistrations.filter((registration) => {
    const event = registration.event;
    if (!event) return false;
    const day = event.eventDate ? new Date(event.eventDate).toISOString().slice(0, 10) : null;
    const endTime = day
      ? new Date(`${day}T${event.eventEndTime || '23:59'}:00+05:00`)
      : new Date(event.closesAt);
    return endTime > clock;
  });
  const openEvents = events.filter((event) => event.state === 'Open');
  const respond = async (invitation, response) => {
    setBusyInvitation(invitation._id);
    setError('');
    setMessage('');
    try {
      await respondToTeamInvitation(invitation._id, response);
      setMessage(response === 'accept' ? 'Team invitation accepted.' : 'Team invitation declined.');
      await reload();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusyInvitation('');
    }
  };
  const markRead = async (notification) => {
    if (notification.isRead) return;
    try {
      await markNotificationRead(notification._id);
      await reload();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="YOUR FESTIVAL" title="Participant Dashboard" description="Your profile and registration opportunities at a glance." />
      <Notice message={error} />
      <Notice message={message} type="success" />
      {data && <>
        <div className="welcome-strip">
          <div><span className="eyebrow">WELCOME</span><h2>{data.user.name}</h2><p>{data.user.university} · Division {data.user.division}</p></div>
          <Link className="button button-light" to="/profile">My Profile <ArrowRight size={16} /></Link>
        </div>
        <div className="dashboard-stats registration-stats">
          <div className="dashboard-stat"><span>Confirmed</span><strong>{confirmedRegistrations.length}</strong><small>Confirmed Workshop entries</small></div>
          <div className="dashboard-stat"><span>Waiting List</span><strong>{waitingRegistrations.length}</strong><small>Active waiting-list entries</small></div>
          <div className="dashboard-stat"><span>Allowance remaining</span><strong>{data.allowance?.remaining ?? 0}</strong><small>Of {data.allowance?.limit ?? 3} confirmed entries</small></div>
          <div className="dashboard-stat"><span>Upcoming</span><strong>{upcomingRegistrations.length}</strong><small>Confirmed or waiting-list events</small></div>
          <div className="dashboard-stat"><span>Withdrawn</span><strong>{withdrawnRegistrations.length}</strong><small>Registration history</small></div>
          <div className="dashboard-stat"><span>Unread notifications</span><strong>{data.unreadNotificationCount || 0}</strong><small>Updates for your entries and teams</small></div>
        </div>
        <Panel title="Open events">
          <div className="panel-content">
            {openEvents.length
              ? <div className="event-grid compact-grid">{openEvents.map((event) => <EventCard key={event._id} event={event} />)}</div>
              : <div className="empty-panel">There are no events currently open for registration.</div>}
          </div>
        </Panel>
        <Panel title="My Registrations">
          <div className="panel-content">
            {registrations.length ? (
              <div className="registration-list">
                {registrations.map((registration) => {
                  const event = registration.event;
                  if (!event) return null;
                  return (
                    <article className="registration-item" key={registration._id}>
                      <div className="registration-item-info">
                        <span className="event-code">{event.code}</span>
                        <h3><Link to={`/events/${event._id}`}>{event.title}</Link></h3>
                        <p>{formatEventDay(event.eventDate)} · {event.venue || 'Venue to be announced'}</p>
                        <small>Requested {formatDate(registration.submittedAt || registration.registeredAt)}</small>
                        {registration.confirmedAt && <small>Confirmed {formatDate(registration.confirmedAt)}</small>}
                        {(registration.withdrawnAt || registration.cancelledAt) && <small>Withdrawn {formatDate(registration.withdrawnAt || registration.cancelledAt)}</small>}
                        <span className={`registration-badge registration-${statusOf(registration).toLowerCase().replace(/\s+/g, '-')}`}>
                          {statusOf(registration)}
                        </span>
                      </div>
                      <RegistrationActions
                        event={event}
                        initialRegistration={registration}
                        initialAllowance={data.allowance}
                        onChange={reload}
                      />
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty-panel">
                You have not registered for an event yet. Browse the <Link className="text-link" to="/events">event catalogue</Link>.
              </div>
            )}
          </div>
        </Panel>
        <Panel title="Competition teams">
          <div className="panel-content">
            {data.teams.length ? (
              <div className="registration-list">
                {data.teams.map((team) => (
                  <article className="registration-item" key={team._id}>
                    <div className="registration-item-info">
                      <span className="team-code">TEAM CODE {team.code}</span>
                      <h3>{team.name}</h3>
                      <p>{team.event?.code} · Captain: {team.captain?.name || 'Unavailable'}</p>
                      <small>{team.members.map((member) => member.name).join(', ')}</small>
                      {team.registration && <span className={`registration-badge registration-${team.registration.status.toLowerCase().replace(/\s+/g, '-')}`}>{team.registration.status}</span>}
                    </div>
                    <Link className="button button-outline" to={`/events/${team.event?._id}`}>Manage team</Link>
                  </article>
                ))}
              </div>
            ) : <div className="empty-panel">You have not joined a Competition team yet.</div>}
          </div>
        </Panel>
        <Panel title="Received invitations">
          <div className="panel-content">
            {data.invitations.length ? (
              <div className="registration-list">
                {data.invitations.map((invitation) => (
                  <article className="registration-item" key={invitation._id}>
                    <div className="registration-item-info">
                      <span className="event-code">{invitation.event?.code}</span>
                      <h3>{invitation.team?.name || 'Competition team'}</h3>
                      <p>Captain: {invitation.team?.captain?.name || 'Unavailable'} · {invitation.status}</p>
                      <small>Received {formatDate(invitation.createdAt)}</small>
                    </div>
                    {invitation.status === 'Pending' ? (
                      <div className="team-actions">
                        <button className="button button-dark button-small" disabled={Boolean(busyInvitation)} onClick={() => respond(invitation, 'accept')}>
                          {busyInvitation === invitation._id ? 'Working…' : 'Accept'}
                        </button>
                        <button className="button button-outline button-small" disabled={Boolean(busyInvitation)} onClick={() => respond(invitation, 'decline')}>
                          Decline
                        </button>
                      </div>
                    ) : <Link className="button button-outline" to={`/events/${invitation.event?._id}`}>View event</Link>}
                  </article>
                ))}
              </div>
            ) : <div className="empty-panel">No Competition invitations have been received.</div>}
          </div>
        </Panel>
        <Panel title="Recent notifications">
          <div className="panel-content">
            {data.notifications.length ? (
              <div className="notification-dashboard-list">
                {data.notifications.map((notification) => (
                  <article className={notification.isRead ? '' : 'notification-dashboard-unread'} key={notification._id}>
                    <div>
                      <strong>{notification.title}</strong>
                      <p>{notification.message}</p>
                      <small>{formatDate(notification.createdAt)}</small>
                    </div>
                    <div className="team-actions">
                      {notification.event?._id && <Link className="text-link" to={`/events/${notification.event._id}`}>Open event</Link>}
                      {!notification.isRead && <button className="button button-outline button-small" onClick={() => markRead(notification)}>Mark read</button>}
                    </div>
                  </article>
                ))}
              </div>
            ) : <div className="empty-panel">You have no notifications yet.</div>}
          </div>
        </Panel>
        <div className="account-summary">
          <span>University</span><strong>{data.user.university}</strong>
          <span>Academic division</span><strong>{data.user.division}</strong>
          <span>Email</span><strong>{data.user.email}</strong>
        </div>
      </>}
    </div>
  );
}
