import { ArrowRight, Clock3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatDate, stateClass } from '../../utils/format.js';

export default function EventCard({ event }) {
  return (
    <Link to={`/events/${event._id}`} className="event-card">
      <div className="event-card-top">
        <span className="event-code">{event.code}</span>
        <span className={stateClass(event.state)}>{event.state}</span>
      </div>
      <h3>{event.title}</h3>
      <div className="event-tags">
        <span className="format-tag">{event.format}</span>
        <span>PKR {Number(event.fee).toLocaleString('en-PK')}</span>
      </div>
      {event.format === 'Workshop' && (
        <p className="event-card-registration-stats">
          {event.confirmedRegistrationCount ?? event.registeredCount ?? 0} confirmed
          {' · '}{event.availableSeats} seats
          {' · '}{event.waitingListSize ?? event.waitingListCount ?? 0} waiting
        </p>
      )}
      <div className="event-card-bottom">
        <span><Clock3 size={14} /> Closes {formatDate(event.closesAt)}</span>
        <ArrowRight size={17} />
      </div>
    </Link>
  );
}
