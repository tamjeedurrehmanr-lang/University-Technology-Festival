import { useEffect, useState } from 'react';
import { ArrowRight, Clock3, Code2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import StatGrid from '../components/dashboard/StatGrid.jsx';
import { getOrganizerDashboard } from '../services/festivalService.js';
import { errorMessage } from '../services/api.js';
import { formatClock } from '../utils/format.js';

export default function OrganizerDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getOrganizerDashboard().then(setData).catch((reason) => setError(errorMessage(reason)));
  }, []);

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="ORGANIZER WORKSPACE" title="Organizer Dashboard" description="Track your event programme and registration states.">
        <Link className="button button-dark" to="/manage-events">Manage Events <ArrowRight size={16} /></Link>
      </PageIntro>
      <Notice message={error} />
      {data && <>
        <div className="welcome-strip welcome-compact">
          <div><span className="eyebrow">SIGNED IN AS</span><h2>{data.user.name}</h2></div>
          <span className="clock-chip"><Clock3 size={15} /> {data.festival ? formatClock(data.festival.festivalClock) : 'Clock not configured'}</span>
        </div>
        <StatGrid items={[
          ['Draft events', data.counts.draft, 'Not visible publicly'],
          ['Published', data.counts.published, 'Public event listings'],
          ['Upcoming', data.counts.Upcoming, 'Registration not open'],
          ['Open', data.counts.Open, 'Accepting registration'],
          ['Closed', data.counts.Closed, 'Registration ended']
        ]} />
        <Link to="/manage-events" className="action-tile">
          <span className="stat-icon"><Code2 size={19} /></span>
          <span><strong>Manage Events</strong><small>Create, edit, publish, and unpublish your events.</small></span>
          <ArrowRight />
        </Link>
      </>}
    </div>
  );
}
