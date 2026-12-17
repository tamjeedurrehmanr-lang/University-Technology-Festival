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

export default function RegistrationActions({ event, initialRegistration, onChange }) {
  const { user } = useAuth();
  const [registration, setRegistration] = useState(initialRegistration ?? null);
  const [availableSeats, setAvailableSeats] = useState(event.availableSeats ?? event.capacity);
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
    setError('');

    if (user?.role !== 'Participant') {
      setLoaded(true);
      setRegistration(null);
      setCanRegister(false);
      setCanCancel(false);
      return () => { active = false; };
    }

    if (initialRegistration !== undefined) {
      setRegistration(initialRegistration);
      setCanRegister(!initialRegistration && event.state === 'Open' && (event.availableSeats ?? event.capacity) > 0);
      setCanCancel(initialRegistration?.registrationStatus === 'Registered' &&
        (event.state === 'Upcoming' || event.state === 'Open'));
      setLoaded(true);
      return () => { active = false; };
    }

    setLoaded(false);
    getEventRegistration(event._id)
      .then((result) => {
        if (!active) return;
        setRegistration(result.registration);
        setAvailableSeats(result.event.availableSeats);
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
  }, [event._id, event.state, event.availableSeats, event.capacity, initialRegistration, user?.role]);

  const applyResult = async (result) => {
    setRegistration(result.registration);
    setAvailableSeats(result.event.availableSeats);
    setCanRegister(false);
    setCanCancel(result.registration?.registrationStatus === 'Registered' &&
      (result.event.state === 'Upcoming' || result.event.state === 'Open'));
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

  const cancel = async () => {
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

  const isRegistered = registration?.registrationStatus === 'Registered';
  const isCancelled = registration?.registrationStatus === 'Cancelled';
  return (
    <div className="registration-actions">
      <Notice message={error} />
      <Notice message={message} type="success" />
      <p className="registration-seats">
        Available seats: <strong>{availableSeats}</strong> of {event.capacity}
      </p>
      {user?.role === 'Participant' && !loaded ? (
        <button className="button button-outline" disabled>Checking registration…</button>
      ) : isRegistered && canCancel ? (
        <button className="button button-warning" onClick={() => setConfirming(true)} disabled={busy}>
          Cancel Registration
        </button>
      ) : isRegistered ? (
        <p className="registration-status-message" role="status">
          Registration cancellation is no longer available because the cancellation deadline has passed.
        </p>
      ) : isCancelled ? (
        <p className="registration-status-message" role="status">Registration cancelled. This event registration cannot be reactivated.</p>
      ) : event.state === 'Upcoming' ? (
        <button className="button button-outline" disabled>Registration Not Open Yet</button>
      ) : event.state === 'Closed' ? (
        <button className="button button-outline" disabled>Registration Closed</button>
      ) : availableSeats <= 0 ? (
        <button className="button button-outline" disabled>Event Full</button>
      ) : !user ? (
        <Link className="button button-dark" to="/sign-in">Sign in to register</Link>
      ) : user.role !== 'Participant' ? (
        <p className="registration-status-message">Event registration is available to participants.</p>
      ) : (
        <button className="button button-dark" onClick={register} disabled={busy || !canRegister}>
          {busy ? 'Registering…' : 'Register Now'}
        </button>
      )}
      {confirming && (
        <div className="registration-confirm" role="alertdialog" aria-labelledby={`cancel-title-${event._id}`}>
          <p id={`cancel-title-${event._id}`}>Are you sure you want to cancel your registration for this event?</p>
          <div className="registration-confirm-actions">
            <button className="button button-warning" onClick={cancel} disabled={busy}>
              {busy ? 'Cancelling…' : 'Confirm Cancellation'}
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
