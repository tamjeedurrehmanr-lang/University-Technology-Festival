import { useCallback, useEffect, useState } from 'react';
import { Clock3, Plus, ShieldCheck } from 'lucide-react';
import Field from '../components/common/Field.jsx';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import Panel from '../components/common/Panel.jsx';
import { createStaffUser } from '../services/userService.js';
import { getAdminDashboard, saveFestivalSettings } from '../services/festivalService.js';
import { getAdminEvents, publishAdminEvent } from '../services/eventService.js';
import { errorMessage } from '../services/api.js';
import { formatClock, formatDate, pktIso, stateClass, toPktInput } from '../utils/format.js';
import { Link } from 'react-router-dom';

export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [events, setEvents] = useState([]);
  const [publishingEventId, setPublishingEventId] = useState('');
  const [form, setForm] = useState({ title: '', startDate: '', openingTime: '09:00', closingTime: '21:00', festivalClock: '' });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [userForm, setUserForm] = useState({ name: '', email: '', password: '', role: 'Organizer' });
  const [userMessage, setUserMessage] = useState('');
  const [userError, setUserError] = useState('');

  const load = useCallback(async () => {
    try {
      const [result, eventRecords] = await Promise.all([getAdminDashboard(), getAdminEvents()]);
      setData(result);
      setEvents(eventRecords);
      if (result.festival) {
        setForm({
          title: result.festival.title,
          startDate: result.festival.startDate,
          openingTime: result.festival.openingTime,
          closingTime: result.festival.closingTime,
          festivalClock: toPktInput(result.festival.festivalClock)
        });
      }
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const saveSettings = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    try {
      await saveFestivalSettings({ ...form, festivalClock: pktIso(form.festivalClock) });
      setMessage('Festival settings saved.');
      await load();
      window.dispatchEvent(new Event('festival-updated'));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  const createUser = async (event) => {
    event.preventDefault();
    setUserError('');
    setUserMessage('');
    try {
      await createStaffUser(userForm);
      setUserMessage(`${userForm.role} account created.`);
      setUserForm({ name: '', email: '', password: '', role: 'Organizer' });
      await load();
    } catch (reason) {
      setUserError(errorMessage(reason));
    }
  };

  const publishEvent = async (event) => {
    setError('');
    setMessage('');
    setPublishingEventId(event._id);
    try {
      await publishAdminEvent(event._id);
      setMessage('Event published.');
      await load();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPublishingEventId('');
    }
  };

  const nextClockValue = data?.festival?.festivalClock
    ? new Date(new Date(data.festival.festivalClock).getTime() + 60000)
    : null;
  const nextClockMinute = nextClockValue ? toPktInput(nextClockValue) : undefined;

  const userStats = data ? Object.entries(data.userCounts).map(([label, value]) => [label, value, 'Accounts']) : [];
  const eventStats = data ? [
    ['Draft', data.eventCounts.draft, 'Private events'],
    ['Published', data.eventCounts.published, 'Public events'],
    ['Upcoming', data.eventCounts.Upcoming, 'Not yet open'],
    ['Open', data.eventCounts.Open, 'Taking registrations'],
    ['Closed', data.eventCounts.Closed, 'Registration ended']
  ] : [];

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="FESTIVAL CONTROL" title="Admin Dashboard" description="Configure the festival clock, account access, and overall programme." />
      <Notice message={error} />
      <Notice message={message} type="success" />
      {data && <>
        <div className="admin-clock-banner">
          <span className="stat-icon"><Clock3 size={18} /></span>
          <div><small>STORED FESTIVAL CLOCK · PAKISTAN TIME</small><strong>{data.festival ? formatClock(data.festival.festivalClock) : 'Not configured yet'}</strong></div>
          <span className="clock-chip"><ShieldCheck size={15} /> Admin controls</span>
        </div>
        <Panel title="Festival settings">
          <form className="event-form panel-content" onSubmit={saveSettings}>
            <Field label="Festival title" required value={form.title} onChange={(value) => setForm({ ...form, title: value })} />
            <Field label="First festival date" type="date" required disabled={Boolean(data.festival?.datesLocked)} value={form.startDate} onChange={(value) => setForm({ ...form, startDate: value })} hint={data.festival?.datesLocked ? 'Locked after the first event is published.' : 'Festival spans exactly three consecutive calendar days.'} />
            <Field label="Opening time (PKT)" type="time" required value={form.openingTime} onChange={(value) => setForm({ ...form, openingTime: value })} />
            <Field label="Closing time (PKT)" type="time" required value={form.closingTime} onChange={(value) => setForm({ ...form, closingTime: value })} />
            <Field label="Festival clock (PKT)" type="datetime-local" min={nextClockMinute} required value={form.festivalClock} onChange={(value) => setForm({ ...form, festivalClock: value })} hint={nextClockValue ? `Earliest allowed: ${formatClock(nextClockValue)} PKT. The clock cannot move backwards.` : 'Pakistan time; one-minute precision.'} />
            <div className="form-actions"><button type="submit" className="button button-dark"><Clock3 size={16} /> Advance Clock</button></div>
          </form>
        </Panel>
        <div className="admin-columns">
          <Panel title="Accounts by role"><div className="mini-stat-list">{userStats.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></Panel>
          <Panel title="Festival events"><div className="mini-stat-list">{eventStats.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div></Panel>
        </div>
        <Panel title="Festival-wide registrations">
          <div className="mini-stat-list">
            <div><span>Confirmed entries</span><strong>{data.registrationStats.confirmedCount}</strong></div>
            <div><span>Waiting-list entries</span><strong>{data.registrationStats.waitingListCount}</strong></div>
            <div><span>Available published-event seats</span><strong>{data.registrationStats.availableSeats} / {data.registrationStats.capacity}</strong></div>
            <div><span>All historical entries</span><strong>{data.registrationStats.historyCount}</strong></div>
          </div>
        </Panel>
        <Panel title="Event records">
          {events.length ? (
            <div className="managed-list">
              {events.map((event) => (
                <article className="managed-event" key={event._id}>
                  <div className="managed-event-info">
                    <span className="event-code">{event.code}</span>
                    <h3>{event.title}</h3>
                    <div className="event-tags">
                      <span className="format-tag">{event.format}</span>
                      <span className={stateClass(event.status === 'draft' ? 'Draft' : event.state)}>
                        {event.status === 'draft' ? 'Draft' : `Published · ${event.state}`}
                      </span>
                    </div>
                    <small>{event.organizerName} · Closes {formatDate(event.closesAt)}</small>
                    <small>Capacity {event.capacity} · Confirmed {event.confirmedRegistrationCount} · Available {event.availableSeats} · Waiting list {event.waitingListSize}</small>
                  </div>
                  <div className="managed-actions">
                    <Link className="button button-outline button-small" to={`/admin/events/${event._id}/registrations`}>Registrations</Link>
                    {event.status === 'draft' && (
                      <button
                        type="button"
                        className="button button-accent button-small"
                        disabled={publishingEventId === event._id}
                        onClick={() => publishEvent(event)}
                      >
                        {publishingEventId === event._id ? 'Publishing…' : 'Publish'}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          ) : <div className="panel-content"><p>No events have been created yet.</p></div>}
        </Panel>
        <Panel title="Create Organizer or Judge account">
          <form className="event-form panel-content" onSubmit={createUser}>
            <Notice message={userError} />
            <Notice message={userMessage} type="success" />
            <Field label="Full name" required value={userForm.name} onChange={(value) => setUserForm({ ...userForm, name: value })} />
            <Field label="Email address" type="email" required value={userForm.email} onChange={(value) => setUserForm({ ...userForm, email: value })} />
            <Field label="Temporary password" type="password" required minLength={10} value={userForm.password} onChange={(value) => setUserForm({ ...userForm, password: value })} hint="At least 10 characters." />
            <label className="field"><span>Role</span><select value={userForm.role} onChange={(event) => setUserForm({ ...userForm, role: event.target.value })}><option>Organizer</option><option>Judge</option></select></label>
            <div className="form-actions"><button className="button button-dark"><Plus size={16} /> Create User</button></div>
          </form>
        </Panel>
      </>}
    </div>
  );
}
