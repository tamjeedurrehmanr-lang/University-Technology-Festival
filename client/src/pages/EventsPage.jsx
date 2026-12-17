import { useEffect, useState } from 'react';
import { ArrowDownUp, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import PageIntro from '../components/common/PageIntro.jsx';
import Notice from '../components/common/Notice.jsx';
import EventCard from '../components/events/EventCard.jsx';
import { getPublicEvents } from '../services/eventService.js';
import { errorMessage } from '../services/api.js';

export default function EventsPage() {
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('');
  const [state, setState] = useState('');
  const [sort, setSort] = useState('');
  const [order, setOrder] = useState('asc');
  const [page, setPage] = useState(1);
  const [events, setEvents] = useState([]);
  const [count, setCount] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      getPublicEvents({ search: search.trim(), format, state, sort, order })
        .then((data) => { setEvents(data.events); setCount(data.count); setError(''); })
        .catch((reason) => setError(errorMessage(reason)));
    }, search ? 180 : 0);
    return () => clearTimeout(timer);
  }, [search, format, state, sort, order]);

  const pageCount = Math.max(1, Math.ceil(count / 6));
  const visible = events.slice((page - 1) * 6, page * 6);
  const update = (setter) => (event) => { setter(event.target.value); setPage(1); };
  const clear = () => { setSearch(''); setFormat(''); setState(''); setSort(''); setOrder('asc'); setPage(1); };

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="FESTIVAL PROGRAMME" title="Events" description="Find your next challenge, skill, or bright idea." />
      <div className="catalog-tools">
        <label className="search-field"><Search size={18} /><input placeholder="Search events by title…" value={search} onChange={update(setSearch)} /></label>
        <select aria-label="Filter by format" value={format} onChange={update(setFormat)}><option value="">All formats</option><option>Workshop</option><option>Competition</option></select>
        <select aria-label="Filter by state" value={state} onChange={update(setState)}><option value="">All states</option><option>Upcoming</option><option>Open</option><option>Closed</option></select>
        <select aria-label="Sort events" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}><option value="">Festival order</option><option value="fee">Fee</option><option value="closing">Closing time</option></select>
        {sort && <button className="sort-direction" onClick={() => { setOrder((value) => value === 'asc' ? 'desc' : 'asc'); setPage(1); }} title={`Sort ${order === 'asc' ? 'descending' : 'ascending'}`}><ArrowDownUp size={17} /> {order === 'asc' ? 'Ascending' : 'Descending'}</button>}
        <button className="clear-button" onClick={clear}>Clear Filters</button>
      </div>
      <div className="results-line"><span><strong>{count}</strong> {count === 1 ? 'event' : 'events'} found</span><span>Showing {count ? (page - 1) * 6 + 1 : 0}–{Math.min(page * 6, count)} of {count}</span></div>
      <Notice message={error} />
      {visible.length ? (
        <div className="event-grid">{visible.map((event) => <EventCard key={event._id} event={event} />)}</div>
      ) : (
        <div className="empty-panel empty-large"><div className="empty-symbol"><Search size={25} /></div><h2>No events found</h2><p>Try adjusting your search or filters to discover more.</p><button className="button button-dark" onClick={clear}>Clear Filters</button></div>
      )}
      {count > 6 && (
        <div className="pagination">
          <button aria-label="Previous page" disabled={page === 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft size={18} /></button>
          <span>Page {page} of {pageCount}</span>
          <button aria-label="Next page" disabled={page === pageCount} onClick={() => setPage((value) => value + 1)}><ChevronRight size={18} /></button>
        </div>
      )}
    </div>
  );
}
