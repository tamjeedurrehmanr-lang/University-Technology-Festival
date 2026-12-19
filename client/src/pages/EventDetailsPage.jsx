import { useEffect, useState } from 'react';
import { ChevronLeft, Code2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import RegistrationActions from '../components/events/RegistrationActions.jsx';
import CompetitionTeams from '../components/events/CompetitionTeams.jsx';
import { getEventDetails } from '../services/eventService.js';
import { errorMessage } from '../services/api.js';
import { formatDate, formatEventDay, stateClass } from '../utils/format.js';

export default function EventDetailsPage() {
  const { id } = useParams();
  const [event, setEvent] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getEventDetails(id).then(setEvent).catch((reason) => setError(errorMessage(reason)));
  }, [id]);

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="EVENT INFORMATION" title="Event Details">
        <Link className="text-link" to="/events"><ChevronLeft size={17} /> All events</Link>
      </PageIntro>
      <Notice message={error} />
      {event && (
        <article className="detail-card">
          <div className="detail-cover">
            {event.imageUrl && <img className="detail-banner" src={event.imageUrl} alt={`${event.title} event banner`} />}
            <div className="detail-cover-copy"><span className="event-code">{event.code}</span><h2>{event.title}</h2><span className="format-tag">{event.format}</span></div>
            <span className={stateClass(event.state)}>{event.state}</span>
            <Code2 className="detail-art" size={118} />
          </div>
          <div className="detail-body">
            <p className="detail-description">{event.description}</p>
            <div className="detail-facts">
              <div><span>Category</span><strong>{event.format}</strong></div>
              <div><span>Event date</span><strong>{formatEventDay(event.eventDate)}</strong></div>
              <div><span>Event time</span><strong>{event.eventStartTime && event.eventEndTime ? `${event.eventStartTime}–${event.eventEndTime} PKT` : 'To be announced'}</strong></div>
              <div><span>Venue</span><strong>{event.venue || 'To be announced'}</strong></div>
              <div><span>Event status</span><strong>{event.status === 'published' ? 'Published' : 'Draft'}</strong></div>
              <div><span>Registration state</span><strong className={stateClass(event.state)}>{event.state}</strong></div>
              <div><span>Registration opens</span><strong>{formatDate(event.opensAt)}</strong></div>
              <div><span>Registration closes</span><strong>{formatDate(event.closesAt)}</strong></div>
              <div><span>Maximum participants</span><strong>{event.capacity}</strong></div>
              <div><span>Confirmed registrations</span><strong>{event.confirmedRegistrationCount ?? event.registeredCount ?? 0}</strong></div>
              <div><span>Available seats</span><strong>{event.availableSeats}</strong></div>
              <div><span>Waiting-list size</span><strong>{event.waitingListSize ?? event.waitingListCount ?? 0}</strong></div>
              <div><span>Registration fee</span><strong>{Number(event.fee) ? `PKR ${Number(event.fee).toLocaleString('en-PK')}` : 'Free'}</strong></div>
              <div><span>Organizer</span><strong>{event.organizerName || 'Festival Organizer'}</strong></div>
            </div>
            <RegistrationActions event={event} />
            {event.format === 'Competition' && <CompetitionTeams event={event} />}
          </div>
        </article>
      )}
    </div>
  );
}
