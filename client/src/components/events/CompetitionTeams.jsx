import { useCallback, useEffect, useState } from 'react';
import Notice from '../common/Notice.jsx';
import useAuth from '../../hooks/useAuth.js';
import {
  createCompetitionTeam,
  getMyTeams,
  getReceivedTeamInvitations,
  getTeamInvitations,
  inviteTeamMember,
  leaveCompetitionTeam,
  respondToTeamInvitation,
  revokeTeamInvitation,
  submitTeamRegistration,
  transferTeamCaptain,
  withdrawTeamRegistration
} from '../../services/teamService.js';
import { errorMessage } from '../../services/api.js';
import { formatDate } from '../../utils/format.js';

export default function CompetitionTeams({ event }) {
  const { user } = useAuth();
  const [teams, setTeams] = useState([]);
  const [received, setReceived] = useState([]);
  const [outgoing, setOutgoing] = useState({});
  const [teamName, setTeamName] = useState('');
  const [inviteEmails, setInviteEmails] = useState({});
  const [captains, setCaptains] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reload = useCallback(async () => {
    try {
      const [nextTeams, nextReceived] = await Promise.all([
        getMyTeams(event._id),
        getReceivedTeamInvitations(event._id)
      ]);
      const nextOutgoing = {};
      await Promise.all(nextTeams.map(async (team) => {
        if (String(team.captain?._id) === String(user?.id)) {
          nextOutgoing[team._id] = await getTeamInvitations(team._id);
        }
      }));
      setTeams(nextTeams);
      setReceived(nextReceived);
      setOutgoing(nextOutgoing);
      setError('');
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }, [event._id, user?.id]);

  useEffect(() => {
    if (user?.role === 'Participant') reload();
  }, [reload, user?.role]);

  const runAction = async (action, successMessage) => {
    setBusy(true);
    setError('');
    setMessage('');
    let succeeded = false;
    try {
      await action();
      setMessage(successMessage);
      await reload();
      succeeded = true;
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
    return succeeded;
  };

  if (user?.role !== 'Participant') {
    return (
      <section className="competition-teams">
        <h2>Competition teams</h2>
        <p>Sign in as a participant to create or join a Competition team.</p>
      </section>
    );
  }

  const pendingReceived = received.filter((invitation) => invitation.status === 'Pending');
  const canManageTeam = (team) => team.status === 'Recruiting' && event.state === 'Open';

  return (
    <section className="competition-teams">
      <div className="competition-teams-heading">
        <div>
          <span className="eyebrow">COMPETITION ENTRY</span>
          <h2>Teams</h2>
          <p>Build a team of 2–4 accepted participants, then submit one entry for the whole roster.</p>
        </div>
      </div>
      <Notice message={error} />
      <Notice message={message} type="success" />

      {pendingReceived.length > 0 && (
        <div className="team-invitations">
          <h3>Invitations to join</h3>
          {pendingReceived.map((invitation) => (
            <article className="team-invitation" key={invitation._id}>
              <div>
                <strong>{invitation.team?.name || 'Competition team'}</strong>
                <span>{invitation.event?.code} · Expires {formatDate(invitation.expiresAt)}</span>
                {invitation.team?.captain?.name && <span>Captain: {invitation.team.captain.name}</span>}
              </div>
              <div className="team-actions">
                <button
                  className="button button-dark button-small"
                  disabled={busy}
                  onClick={() => runAction(
                    () => respondToTeamInvitation(invitation._id, 'accept'),
                    'Invitation accepted.'
                  )}
                >
                  Accept
                </button>
                <button
                  className="button button-outline button-small"
                  disabled={busy}
                  onClick={() => runAction(
                    () => respondToTeamInvitation(invitation._id, 'decline'),
                    'Invitation declined.'
                  )}
                >
                  Decline
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {teams.map((team) => {
        const isCaptain = String(team.captain?._id) === String(user.id);
        const manageable = canManageTeam(team);
        const pending = outgoing[team._id] || [];
        return (
          <article className="competition-team-card" key={team._id}>
            <div className="competition-team-title">
              <div>
                <span className="team-code">TEAM CODE {team.code}</span>
                <h3>{team.name}</h3>
                <p>Captain: {team.captain?.name || 'Unavailable'} · {team.members.length} accepted member(s)</p>
              </div>
              <span className={`team-state team-state-${team.status.toLowerCase()}`}>{team.status}</span>
            </div>
            <ul className="competition-team-roster">
              {team.members.map((member) => (
                <li key={member.participantId}>
                  <span>{member.name}{member.isCaptain ? ' · Captain' : ''}</span>
                  <small>{member.university || 'University not provided'} · Division {member.division || '—'}</small>
                </li>
              ))}
            </ul>

            {team.registration && (
              <p className="team-registration-status" role="status">
                Entry status: <strong>{team.registration.status}</strong>
                {team.registration.submittedAt && ` · Submitted ${formatDate(team.registration.submittedAt)}`}
              </p>
            )}
            {isCaptain && ['Confirmed', 'Waiting List'].includes(team.registration?.status) && event.state === 'Open' && (
              <button
                className="button button-warning button-small"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Withdraw ${team.name}'s Competition registration? The team will be unlocked.`)) {
                    runAction(
                      () => withdrawTeamRegistration(team._id),
                      'Team registration withdrawn and the roster unlocked.'
                    );
                  }
                }}
              >
                Withdraw team registration
              </button>
            )}

            {isCaptain && manageable && (
              <>
                <form
                  className="team-inline-form"
                  onSubmit={(submitEvent) => {
                    submitEvent.preventDefault();
                    const email = inviteEmails[team._id]?.trim();
                    if (!email) return;
                    runAction(
                      () => inviteTeamMember(team._id, email),
                      `Invitation sent to ${email}.`
                    ).then((succeeded) => {
                      if (succeeded) setInviteEmails((current) => ({ ...current, [team._id]: '' }));
                    });
                  }}
                >
                  <label>
                    Invite participant by registered email
                    <input
                      type="email"
                      required
                      maxLength="254"
                      value={inviteEmails[team._id] || ''}
                      onChange={(change) => setInviteEmails((current) => ({
                        ...current,
                        [team._id]: change.target.value
                      }))}
                    />
                  </label>
                  <button className="button button-outline button-small" disabled={busy}>Send invitation</button>
                </form>

                {pending.length > 0 && (
                  <div className="team-pending-list">
                    <h4>Pending invitations</h4>
                    {pending.map((invitation) => (
                      <div key={invitation._id}>
                        <span>{invitation.recipient?.email || invitation.recipientEmail}</span>
                        <button
                          className="button button-outline button-small"
                          disabled={busy}
                          onClick={() => runAction(
                            () => revokeTeamInvitation(invitation._id),
                            'Invitation revoked.'
                          )}
                        >
                          Revoke
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {team.members.some((member) => !member.isCaptain) && (
                  <form
                    className="team-inline-form team-captain-form"
                    onSubmit={(submitEvent) => {
                      submitEvent.preventDefault();
                      if (!captains[team._id]) return;
                      runAction(
                        () => transferTeamCaptain(team._id, captains[team._id]),
                        'Captaincy transferred.'
                      );
                    }}
                  >
                    <label>
                      Transfer captaincy to
                      <select
                        required
                        value={captains[team._id] || ''}
                        onChange={(change) => setCaptains((current) => ({
                          ...current,
                          [team._id]: change.target.value
                        }))}
                      >
                        <option value="">Select an accepted member</option>
                        {team.members.filter((member) => !member.isCaptain).map((member) => (
                          <option key={member.participantId} value={member.participantId}>{member.name}</option>
                        ))}
                      </select>
                    </label>
                    <button className="button button-outline button-small" disabled={busy}>Transfer</button>
                  </form>
                )}

                <button
                  className="button button-dark button-small"
                  disabled={busy || team.members.length < 2}
                  onClick={() => runAction(
                    () => submitTeamRegistration(team._id),
                    'Competition registration submitted.'
                  )}
                >
                  Submit team registration
                </button>
                {team.members.length < 2 && <small className="team-hint">At least two accepted members are required to register.</small>}
              </>
            )}

            {!isCaptain && manageable && (
              <button
                className="button button-outline button-small"
                disabled={busy}
                onClick={() => runAction(() => leaveCompetitionTeam(team._id), 'You left the team.')}
              >
                Leave team
              </button>
            )}
          </article>
        );
      })}

      {teams.length === 0 && (
        <form
          className="team-create-form"
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();
            if (!teamName.trim()) return;
            runAction(
              () => createCompetitionTeam(event._id, teamName),
              'Team created. You are its captain.'
            ).then((succeeded) => {
              if (succeeded) setTeamName('');
            });
          }}
        >
          <label>
            Create a team
            <input
              type="text"
              required
              minLength="2"
              maxLength="80"
              value={teamName}
              onChange={(change) => setTeamName(change.target.value)}
              placeholder="Team name"
            />
          </label>
          <button className="button button-dark" disabled={busy || event.state !== 'Open'}>
            {busy ? 'Working…' : 'Create team'}
          </button>
          {event.state !== 'Open' && <small>Teams can only be created while Competition registration is open.</small>}
        </form>
      )}
    </section>
  );
}
