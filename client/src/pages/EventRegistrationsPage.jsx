import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import Panel from '../components/common/Panel.jsx';
import StatGrid from '../components/dashboard/StatGrid.jsx';
import {
  getAdminEventRegistrations,
  getOrganizerEventRegistrations,
  withdrawOrganizerRegistration
} from '../services/eventService.js';
import { errorMessage } from '../services/api.js';
import { formatDate } from '../utils/format.js';

function participantName(participant) {
  return participant && typeof participant === 'object' ? participant.name : 'Participant';
}

function rosterText(entry) {
  if (entry.entryType !== 'Team') return participantName(entry.participant);
  return (entry.originalTeamRoster || []).map((member) => (
    `${member.name}${String(member.participant) === String(entry.originalCaptain?._id || entry.originalCaptain) ? ' (captain)' : ''}`
  )).join(', ');
}

function RegistrationCard({ entry, waitlist, onWithdraw, busy, canWithdraw }) {
  const [reason, setReason] = useState('');
  const participant = entry.participant && typeof entry.participant === 'object' ? entry.participant : null;
  const team = entry.team && typeof entry.team === 'object' ? entry.team : null;
  return (
    <article className="organizer-registration-card">
      <div className="organizer-registration-heading">
        <div>
          <strong>{team?.name || participantName(participant)}</strong>
          <span>{entry.entryType === 'Team' ? `Team · ${rosterText(entry)}` : `${participant?.university || 'University not provided'} · Division ${participant?.division || entry.divisionSnapshot || '—'}`}</span>
          <small>Submitted {formatDate(entry.submittedAt)} · Priority division {entry.divisionSnapshot || '—'}</small>
        </div>
        {waitlist && <span className="team-code">WAITLIST #{entry.priority}</span>}
      </div>
      {entry.entryType === 'Team' && <ul className="organizer-roster">{(entry.originalTeamRoster || []).map((member) => (
        <li key={member.participant}>{member.name} · Division {member.division} · {member.university || 'University not provided'}</li>
      ))}</ul>}
      {waitlist && entry.blockers?.length > 0 && (
        <div className="entry-blockers">
          <strong>Promotion currently blocked</strong>
          {entry.blockers.map((blocker) => <span key={blocker.participantId}>{blocker.name}: {blocker.reason}</span>)}
        </div>
      )}
      {entry.withdrawalReason && <small>Withdrawal reason: {entry.withdrawalReason}</small>}
      {entry.status === 'Confirmed' && entry.confirmedAt && <small>Confirmed {formatDate(entry.confirmedAt)}</small>}
      {canWithdraw && <div className="organizer-registration-actions">
        <label className="field">
          Organizer withdrawal reason
          <input value={reason} maxLength="500" minLength="5" onChange={(event) => setReason(event.target.value)} />
        </label>
        <button
          className="button button-warning button-small"
          disabled={busy || reason.trim().length < 5}
          onClick={() => onWithdraw(entry, reason)}
        >
          Withdraw entry
        </button>
      </div>}
    </article>
  );
}

export default function EventRegistrationsPage({ readOnly = false }) {
  const { eventId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');

  const reload = useCallback(async () => {
    try {
      setData(await (readOnly ? getAdminEventRegistrations(eventId) : getOrganizerEventRegistrations(eventId)));
      setError('');
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [eventId, readOnly]);

  useEffect(() => { reload(); }, [reload]);

  const withdraw = async (entry, reason) => {
    if (!window.confirm(`Withdraw this entry from ${data.event.title}? The participant(s) will be notified.`)) return;
    setBusyId(entry._id);
    setError('');
    setMessage('');
    try {
      const result = await withdrawOrganizerRegistration(eventId, entry._id, reason.trim());
      setMessage(result.message);
      await reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro eyebrow={readOnly ? 'ADMIN WORKSPACE' : 'ORGANIZER WORKSPACE'} title={data?.event.title || 'Event registrations'} description="Review capacity, confirmed entries, and the division-prioritized waiting list.">
        <Link className="text-link" to={readOnly ? '/admin' : '/manage-events'}><ChevronLeft size={17} /> {readOnly ? 'Admin dashboard' : 'Manage events'}</Link>
      </PageIntro>
      <Notice message={error} />
      <Notice message={message} type="success" />
      {data && <>
        <StatGrid items={[
          ['Capacity', data.event.capacity, data.event.code],
          ['Confirmed', data.event.confirmedRegistrationCount, 'One place per entry'],
          ['Available seats', data.event.availableSeats, 'Calculated from active records'],
          ['Waiting list', data.event.waitingListSize, 'Division A, B, C; then submission time']
        ]} />
        <Panel title={`Confirmed entries · closes ${formatDate(data.event.registrationClosesAt)}`}>
          <div className="panel-content organizer-registration-list">
            {data.confirmedEntries.length
              ? data.confirmedEntries.map((entry) => <RegistrationCard key={entry._id} entry={entry} onWithdraw={withdraw} busy={busyId === entry._id} canWithdraw={!readOnly} />)
              : <div className="empty-panel">No confirmed entries.</div>}
          </div>
        </Panel>
        <Panel title="Waiting-list priority">
          <div className="panel-content organizer-registration-list">
            {data.waitingList.length
              ? data.waitingList.map((entry) => <RegistrationCard key={entry._id} entry={entry} waitlist onWithdraw={withdraw} busy={busyId === entry._id} canWithdraw={!readOnly} />)
              : <div className="empty-panel">The waiting list is empty.</div>}
          </div>
        </Panel>
        <Panel title="Registration history">
          <div className="panel-content organizer-registration-list">
            {data.history.length
              ? data.history.map((entry) => (
                <article className="organizer-registration-card" key={entry._id}>
                  <strong>{entry.team?.name || participantName(entry.participant)}</strong>
                  <span>{entry.status} · Submitted {formatDate(entry.submittedAt)}</span>
                  {entry.withdrawalReason && <small>Reason: {entry.withdrawalReason}</small>}
                </article>
              ))
              : <div className="empty-panel">No historical entries.</div>}
          </div>
        </Panel>
      </>}
    </div>
  );
}
