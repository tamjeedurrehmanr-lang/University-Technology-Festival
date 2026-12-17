import { useCallback, useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import EventCard from '../components/events/EventCard.jsx';
import RegistrationActions from '../components/events/RegistrationActions.jsx';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import Panel from '../components/common/Panel.jsx';
import { getParticipantDashboard } from '../services/eventService.js';
import { errorMessage } from '../services/api.js';
import { formatDate, formatEventDay } from '../utils/format.js';

export default function ParticipantDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      setData(await getParticipantDashboard());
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
  const activeRegistrations = registrations.filter((registration) => registration.registrationStatus === 'Registered');
  const cancelledRegistrations = registrations.filter((registration) => registration.registrationStatus === 'Cancelled');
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

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="YOUR FESTIVAL" title="Participant Dashboard" description="Your profile and registration opportunities at a glance." />
      <Notice message={error} />
      {data && <>
        <div className="welcome-strip">
          <div><span className="eyebrow">WELCOME</span><h2>{data.user.name}</h2><p>{data.user.university} · Division {data.user.division}</p></div>
          <Link className="button button-light" to="/profile">My Profile <ArrowRight size={16} /></Link>
        </div>
        <div className="dashboard-stats registration-stats">
          <div className="dashboard-stat"><span>Total events available</span><strong>{events.length}</strong><small>Published festival events</small></div>
          <div className="dashboard-stat"><span>Registered</span><strong>{activeRegistrations.length}</strong><small>Active registrations</small></div>
          <div className="dashboard-stat"><span>Upcoming registered</span><strong>{upcomingRegistrations.length}</strong><small>Events still to come</small></div>
          <div className="dashboard-stat"><span>Cancelled</span><strong>{cancelledRegistrations.length}</strong><small>Registration history</small></div>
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
                        <small>Registered {formatDate(registration.registeredAt)}</small>
                        {registration.cancelledAt && <small>Cancelled {formatDate(registration.cancelledAt)}</small>}
                        <span className={`registration-badge registration-${registration.registrationStatus.toLowerCase()}`}>
                          {registration.registrationStatus}
                        </span>
                      </div>
                      <RegistrationActions event={event} initialRegistration={registration} onChange={reload} />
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
        <div className="account-summary">
          <span>University</span><strong>{data.user.university}</strong>
          <span>Academic division</span><strong>{data.user.division}</strong>
          <span>Email</span><strong>{data.user.email}</strong>
        </div>
      </>}
    </div>
  );
}
