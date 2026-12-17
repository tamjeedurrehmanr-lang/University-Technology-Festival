import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CalendarDays, Clock3, Code2, Compass, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import Notice from '../components/common/Notice.jsx';
import { getPublicEvents } from '../services/eventService.js';
import { formatClock, formatDate, addDays } from '../utils/format.js';
import { errorMessage } from '../services/api.js';
import { getFestival } from '../services/festivalService.js';

export default function HomePage() {
  const [festival, setFestival] = useState(null);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    getFestival().then(setFestival).catch((reason) => setError(errorMessage(reason)));
    getPublicEvents().then(({ events: publishedEvents }) => setEvents(publishedEvents))
      .catch((reason) => setError(errorMessage(reason)));
  }, []);

  const deadlines = useMemo(() => events
    .filter((event) => festival?.festivalClock && new Date(event.closesAt) > new Date(festival.festivalClock))
    .sort((a, b) => new Date(a.closesAt) - new Date(b.closesAt) || b.code.localeCompare(a.code))
    .slice(0, 3), [events, festival]);

  return (
    <div className="page-wrap home-page">
      <section className="hero">
        <div className="hero-copy">
          <span className="pill"><Sparkles size={14} /> THREE DAYS. ONE BIG IDEA.</span>
          <h1>{festival?.title || 'University Technology Festival'}</h1>
          <p className="hero-text">A gathering for curious minds, bold ideas, and the technology shaping tomorrow. Learn together. Build something remarkable.</p>
          <div className="hero-actions">
            <Link className="button button-accent" to="/events">Browse Events <ArrowRight size={17} /></Link>
            <Link className="button button-light" to="/register">Register</Link>
            <Link className="text-button" to="/sign-in">Sign In</Link>
          </div>
          <div className="hero-meta">
            <span><CalendarDays size={16} />{festival ? festival.startDate : 'Dates coming soon'}{festival && <span> — {addDays(festival.startDate, 2)}</span>}</span>
            <span><Compass size={16} />{festival?.profileId || 'Festival profile pending'}</span>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" /><div className="orbit orbit-two" />
          <div className="art-center"><Code2 size={45} /></div>
          <div className="art-chip chip-one">01 / CREATE</div>
          <div className="art-chip chip-two">IDEAS → IMPACT</div>
        </div>
      </section>
      <Notice message={error} />
      <section className="home-stats">
        <div className="stat-card"><span className="stat-icon"><CalendarDays size={19} /></span><span className="stat-label">Festival profile</span><strong>{festival?.profileId || '—'}</strong></div>
        <div className="stat-card"><span className="stat-icon"><Clock3 size={19} /></span><span className="stat-label">Festival clock · PKT</span><strong className="stat-clock">{festival ? formatClock(festival.festivalClock) : 'Not configured'}</strong></div>
        <div className="stat-card"><span className="stat-icon"><Code2 size={19} /></span><span className="stat-label">Published events</span><strong>{events.length.toString().padStart(2, '0')}</strong></div>
      </section>
      <section className="deadline-section">
        <div className="section-heading">
          <div><p className="eyebrow">DON’T MISS OUT</p><h2>Registration deadlines</h2></div>
          <Link className="text-link" to="/events">All events <ArrowRight size={16} /></Link>
        </div>
        {deadlines.length ? (
          <div className="deadline-grid">
            {deadlines.map((event, index) => (
              <Link className="deadline-card" to={`/events/${event._id}`} key={event._id}>
                <span className="deadline-index">0{index + 1}</span><span className="format-tag">{event.format}</span>
                <h3>{event.title}</h3>
                <span className="deadline-date"><Clock3 size={15} /> Closes {formatDate(event.closesAt)}</span>
                <ArrowRight className="deadline-arrow" size={18} />
              </Link>
            ))}
          </div>
        ) : <div className="empty-panel">Registration deadlines will appear here when events are published.</div>}
      </section>
    </div>
  );
}
