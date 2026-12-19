import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Notice from '../common/Notice.jsx';
import useAuth from '../../hooks/useAuth.js';
import {
  cancelEventRegistration,
  getEventRegistration,
  registerForEvent
} from '../../services/eventService.js';
import { errorMessage } from '../../services/api.js';

function registrationStatus(registration) {
  if (registration?.status) return registration.status;
  if (registration?.registrationStatus === 'Registered') return 'Confirmed';
  if (registration?.registrationStatus === 'Cancelled') return 'Withdrawn';
  return registration?.registrationStatus || null;
}

function canWithdraw(status) {
  return status === 'Confirmed' || status === 'Waiting List';
}

export default function RegistrationActions({ event, initialRegistration, initialAllowance, onChange }) {
  const { user } = useAuth();
  const [registration, setRegistration] = useState(initialRegistration ?? null);
  const [availableSeats, setAvailableSeats] = useState(event.availableSeats ?? event.capacity);
  const [waitingListSize, setWaitingListSize] = useState(event.waitingListSize ?? event.waitingListCount ?? 0);
  const [allowance, setAllowance] = useState(initialAllowance || null);
  const [canRegister, setCanRegister] = useState(false);
  const [canCancel, setCanCancel] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    setAvailableSeats(event.availableSeats ?? event.capacity);
    setWaitingListSize(event.waitingListSize ?? event.waitingListCount ?? 0);
    setAllowance(initialAllowance || null);
    setError('');

    if (user?.role !== 'Participant') {
      setLoaded(true);
      setRegistration(null);
      setCanRegister(false);
      setCanCancel(false);
      return () => { active = false; };
    }

    if (initialRegistration !== undefined) {
      const status = registrationStatus(initialRegistration);
      setRegistration(initialRegistration);
      setCanRegister(event.format === 'Workshop' && !canWithdraw(status) && event.state === 'Open');
      setCanCancel(event.format === 'Workshop' && canWithdraw(status) && event.state !== 'Closed');
      setLoaded(true);
      return () => { active = false; };
    }

    setLoaded(false);
    getEventRegistration(event._id)
      .then((result) => {
        if (!active) return;
        setRegistration(result.registration);
        setAvailableSeats(result.event.availableSeats);
        setWaitingListSize(result.event.waitingListSize ?? result.event.waitingListCount ?? 0);
        setAllowance(result.allowance);
        setCanRegister(result.canRegister);
        setCanCancel(result.canCancel);
      })
      .catch((reason) => {
        if (active) setError(errorMessage(reason));
      })
      .finally(() => {
        if (active) setLoaded(true);
      });

    return () => { active = false; };
  }, [
    event._id,
    event.format,
    event.state,
    event.availableSeats,
    event.waitingListSize,
    event.waitingListCount,
    event.capacity,
    initialRegistration,
    initialAllowance,
    user?.role
  ]);

  const applyResult = async (result) => {
    setRegistration(result.registration);
    setAvailableSeats(result.event.availableSeats);
    setWaitingListSize(result.event.waitingListSize ?? result.event.waitingListCount ?? 0);
    setAllowance(result.allowance || null);
    setCanRegister(result.canRegister ?? false);
    setCanCancel(result.canCancel ?? false);
    setError('');
    setMessage(result.message);
    setConfirming(false);
    await onChange?.(result);
  };

  const register = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await applyResult(await registerForEvent(event._id));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await applyResult(await cancelEventRegistration(event._id));
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const status = registrationStatus(registration);
  const isConfirmed = status === 'Confirmed';
  const isWaiting = status === 'Waiting List';
  const isWithdrawn = status === 'Withdrawn';
  const remaining = allowance?.remaining ?? 0;
  const registrationLabel = availableSeats > 0 && remaining > 0
    ? 'Register Now'
    : 'Join Waiting List';

  return (
    <div className="registration-actions">
      <Notice message={error} />
      <Notice message={message} type="success" />
      <p className="registration-seats">
        Available seats: <strong>{availableSeats}</strong> of {event.capacity}
        {' · '}Waiting list: <strong>{waitingListSize}</strong>
      </p>
      {user?.role === 'Participant' && (
        <p className="registration-allowance">
          Confirmed-entry allowance: {allowance
            ? `${allowance.confirmedCount} of ${allowance.limit} used · ${allowance.remaining} remaining`
            : 'Checking…'}
        </p>
      )}
      {user?.role === 'Participant' && !loaded ? (
        <button className="button button-outline" disabled>Checking registration…</button>
      ) : isConfirmed && canCancel ? (
        <button className="button button-warning" onClick={() => setConfirming(true)} disabled={busy}>
          Withdraw Registration
        </button>
      ) : isWaiting && canCancel ? (
        <>
          <p className="registration-status-message" role="status">You are on the waiting list.</p>
          <button className="button button-warning" onClick={() => setConfirming(true)} disabled={busy}>
            Withdraw from Waiting List
          </button>
        </>
      ) : isConfirmed || isWaiting ? (
        <p className="registration-status-message" role="status">
          {isWaiting
            ? 'You are on the waiting list.'
            : event.format === 'Competition'
              ? 'The team captain can manage or withdraw this Competition entry below.'
              : 'Registration withdrawal is unavailable because registration has closed.'}
        </p>
      ) : isWithdrawn && canRegister ? (
        <>
          <p className="registration-status-message" role="status">Registration withdrawn. Your history is preserved.</p>
          <button className="button button-dark" onClick={register} disabled={busy || !canRegister}>
            {busy ? 'Registering…' : registrationLabel}
          </button>
        </>
      ) : isWithdrawn ? (
        <p className="registration-status-message" role="status">Registration withdrawn. Your history is preserved.</p>
      ) : event.format !== 'Workshop' ? (
        <p className="registration-status-message">Create or join a team below to register for this Competition.</p>
      ) : event.state === 'Upcoming' ? (
        <button className="button button-outline" disabled>Registration Not Open Yet</button>
      ) : event.state === 'Closed' ? (
        <button className="button button-outline" disabled>Registration Closed</button>
      ) : !user ? (
        <Link className="button button-dark" to="/sign-in">Sign in to register</Link>
      ) : user.role !== 'Participant' ? (
        <p className="registration-status-message">Event registration is available to participants.</p>
      ) : (
        <button className="button button-dark" onClick={register} disabled={busy || !canRegister}>
          {busy ? 'Registering…' : registrationLabel}
        </button>
      )}
      {confirming && (
        <div className="registration-confirm" role="alertdialog" aria-labelledby={`withdraw-title-${event._id}`}>
          <p id={`withdraw-title-${event._id}`}>Withdraw your registration for this Workshop?</p>
          <div className="registration-confirm-actions">
            <button className="button button-warning" onClick={withdraw} disabled={busy}>
              {busy ? 'Withdrawing…' : 'Confirm Withdrawal'}
            </button>
            <button className="button button-outline" onClick={() => setConfirming(false)} disabled={busy}>
              Keep Registration
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
