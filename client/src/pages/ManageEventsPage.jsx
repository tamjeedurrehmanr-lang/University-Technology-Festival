import { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import Field from '../components/common/Field.jsx';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import Panel from '../components/common/Panel.jsx';
import { createOrganizerEvent, deleteOrganizerEvent, getOrganizerEvents, updateEventPublication, updateOrganizerEvent } from '../services/eventService.js';
import { getFestival } from '../services/festivalService.js';
import { errorMessage } from '../services/api.js';
import { addDays, formatDate, pktIso, stateClass, toPktInput } from '../utils/format.js';

const emptyEvent = () => ({
  code: '',
  title: '',
  description: '',
  format: 'Workshop',
  capacity: 20,
  fee: 0,
  opensAt: '',
  closesAt: '',
  eventDate: '',
  eventStartTime: '',
  eventEndTime: '',
  venue: '',
  imageUrl: ''
});

export default function ManageEventsPage() {
  const [events, setEvents] = useState([]);
  const [festival, setFestival] = useState(null);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteError, setDeleteError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      setEvents(await getOrganizerEvents(search));
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [search]);

  useEffect(() => {
    reload();
  }, [reload]);

  useEffect(() => {
    getFestival().then(setFestival).catch((reason) => setError(errorMessage(reason)));
  }, []);

  const edit = (event) => setForm({
    ...event,
    _opened: event.status === 'published' && event.state !== 'Upcoming',
    opensAt: toPktInput(event.opensAt),
    closesAt: toPktInput(event.closesAt),
    eventDate: event.eventDate ? new Date(event.eventDate).toISOString().slice(0, 10) : '',
    eventStartTime: event.eventStartTime || '',
    eventEndTime: event.eventEndTime || '',
    venue: event.venue || '',
    imageUrl: event.imageUrl || ''
  });

  const festivalLastDate = festival?.startDate ? addDays(festival.startDate, 2) : undefined;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    const payload = {
      ...form,
      opensAt: pktIso(form.opensAt),
      closesAt: pktIso(form.closesAt),
      capacity: Number(form.capacity),
      fee: Number(form.fee),
      ...(form.eventDate ? { eventDate: form.eventDate } : { eventDate: undefined }),
      ...(form.eventStartTime ? { eventStartTime: form.eventStartTime } : { eventStartTime: undefined }),
      ...(form.eventEndTime ? { eventEndTime: form.eventEndTime } : { eventEndTime: undefined }),
      ...(form.venue ? { venue: form.venue } : { venue: undefined }),
      ...(form.imageUrl ? { imageUrl: form.imageUrl } : { imageUrl: undefined })
    };
    try {
      if (form._id) await updateOrganizerEvent(form._id, payload);
      else await createOrganizerEvent(payload);
      setForm(null);
      setMessage(form._id ? 'Event saved.' : 'Draft event created.');
      await reload();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (event) => {
    setError('');
    setMessage('');
    try {
      await updateEventPublication(event);
      setMessage(event.status === 'published' ? 'Event unpublished.' : 'Event published.');
      await reload();
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  const removeEvent = async () => {
    if (!deleteTarget) return;
    setDeletingId(deleteTarget._id);
    setDeleteError('');
    setMessage('');
    try {
      await deleteOrganizerEvent(deleteTarget._id);
      setMessage(`"${deleteTarget.title}" was deleted.`);
      setDeleteTarget(null);
      await reload();
    } catch (reason) {
      setDeleteError(errorMessage(reason));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="ORGANIZER WORKSPACE" title="Manage Events" description="Create and maintain the events owned by your account.">
        <button className="button button-dark" onClick={() => setForm(emptyEvent())}><Plus size={17} /> Create Event</button>
      </PageIntro>
      <Notice message={error} />
      <Notice message={message} type="success" />
      <div className="management-tools">
        <label className="search-field"><Search size={17} /><input placeholder="Search by event title or code…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <span>{events.length} {events.length === 1 ? 'event' : 'events'}</span>
      </div>
      {form && (
        <Panel title={form._id ? 'Edit Event' : 'Create Event'} className="editor-panel">
          <form className="event-form panel-content" onSubmit={submit}>
            <Notice message={error} />
            <Field label="Title" required maxLength={120} value={form.title} onChange={(value) => setForm({ ...form, title: value })} />
            {!form._opened && <>
              <Field label="Event code" required disabled={Boolean(form._id)} maxLength={20} value={form.code} onChange={(value) => setForm({ ...form, code: value.toUpperCase() })} hint="Uppercase English letters and digits only; immutable after creation." />
              <label className="field"><span>Format</span><select value={form.format} onChange={(event) => setForm({ ...form, format: event.target.value })}><option>Workshop</option><option>Competition</option></select></label>
              <Field label="Capacity (1–20)" type="number" min="1" max="20" required value={form.capacity} onChange={(value) => setForm({ ...form, capacity: value })} />
              <Field label="Fee (PKR 0–4500)" type="number" min="0" max="4500" required value={form.fee} onChange={(value) => setForm({ ...form, fee: value })} />
              <Field label="Registration opens (Pakistan time)" type="datetime-local" required value={form.opensAt} onChange={(value) => setForm({ ...form, opensAt: value })} />
              <Field label="Registration closes (Pakistan time)" type="datetime-local" required value={form.closesAt} onChange={(value) => setForm({ ...form, closesAt: value })} />
              <Field
                label="Event date"
                type="date"
                min={festival?.startDate}
                max={festivalLastDate}
                required={!form._id}
                value={form.eventDate}
                hint={festival
                  ? `Choose a date from ${festival.startDate} through ${festivalLastDate} (inclusive).`
                  : 'Festival dates are unavailable; reload before creating an event.'}
                onChange={(value) => { setForm({ ...form, eventDate: value }); setError(''); }}
              />
              <Field label="Event starts (Pakistan time)" type="time" required={!form._id} value={form.eventStartTime} onChange={(value) => setForm({ ...form, eventStartTime: value })} />
              <Field label="Event ends (Pakistan time)" type="time" required={!form._id} value={form.eventEndTime} onChange={(value) => setForm({ ...form, eventEndTime: value })} />
              <Field label="Venue" required={!form._id} maxLength={200} value={form.venue} onChange={(value) => setForm({ ...form, venue: value })} />
              <Field label="Event banner URL (optional)" type="url" maxLength={2048} value={form.imageUrl} onChange={(value) => setForm({ ...form, imageUrl: value })} />
            </>}
            <label className="field field-full"><span>Description</span><textarea rows="4" maxLength="4000" required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
            <div className="form-actions">
              <button className="button button-dark" disabled={busy}>{busy ? 'Saving…' : form._id ? 'Save' : 'Create Event'}</button>
              <button type="button" className="button button-outline" onClick={() => setForm(null)}>Cancel</button>
            </div>
          </form>
        </Panel>
      )}
      {deleteTarget && (
        <Panel title="Confirm event deletion" className="editor-panel">
          <div className="delete-confirm panel-content">
            <p>
              Delete <strong>{deleteTarget.title}</strong>? This removes it from the event catalogue.
              Events with registration history cannot be deleted, and published events can only be deleted before registration opens.
            </p>
            <Notice message={deleteError} />
            <div className="form-actions">
              <button className="button button-warning" onClick={removeEvent} disabled={deletingId === deleteTarget._id}>
                <Trash2 size={16} /> {deletingId === deleteTarget._id ? 'Deleting…' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                className="button button-outline"
                onClick={() => { setDeleteTarget(null); setDeleteError(''); }}
                disabled={Boolean(deletingId)}
              >
                Keep Event
              </button>
            </div>
          </div>
        </Panel>
      )}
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
                <small>Closes {formatDate(event.closesAt)} · PKR {event.fee}</small>
                <small>
                  Capacity {event.capacity} · Confirmed {event.confirmedRegistrationCount ?? event.registeredCount ?? 0}
                  {' · '}Available {event.availableSeats} · Waiting list {event.waitingListSize ?? event.waitingListCount ?? 0}
                </small>
                {event.status === 'draft' && event.state !== 'Upcoming' && (
                  <small>To publish, move registration opening after the stored festival clock.</small>
                )}
              </div>
              <div className="managed-actions">
                <Link className="button button-outline button-small" to={`/manage-events/${event._id}/registrations`}>Registrations</Link>
                <button className="button button-outline button-small" onClick={() => edit(event)}>Edit</button>
                <button
                  className={`button button-small ${event.status === 'published' ? 'button-warning' : 'button-accent'}`}
                  disabled={event.status === 'published' && event.state !== 'Upcoming'}
                  title={event.status === 'published' && event.state !== 'Upcoming'
                    ? 'Published events can only be unpublished before registration opens.'
                    : undefined}
                  onClick={() => changeStatus(event)}
                >
                  {event.status === 'published' ? 'Unpublish' : 'Publish'}
                </button>
                <button
                  className="button button-warning button-small"
                  disabled={event.registrationHistoryCount > 0 || (event.status === 'published' && event.state !== 'Upcoming')}
                  title={event.registrationHistoryCount > 0
                    ? 'Events with registration history cannot be deleted.'
                    : event.status === 'published' && event.state !== 'Upcoming'
                      ? 'Published events can only be deleted before registration opens.'
                      : 'Delete this event'}
                  onClick={() => { setDeleteTarget(event); setDeleteError(''); }}
                >
                  <Trash2 size={14} /> Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : !form && (
        <div className="empty-panel empty-large"><h2>No events yet</h2><p>Create your first draft event to get started.</p><button className="button button-dark" onClick={() => setForm(emptyEvent())}><Plus size={17} /> Create Event</button></div>
      )}
    </div>
  );
}
