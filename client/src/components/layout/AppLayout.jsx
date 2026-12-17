import { useCallback, useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Navbar from '../navigation/Navbar.jsx';
import { getFestival } from '../../services/festivalService.js';
import { formatClock } from '../../utils/format.js';

export default function AppLayout() {
  const [festival, setFestival] = useState(null);
  const refreshFestival = useCallback(() => {
    getFestival().then(setFestival).catch(() => setFestival(null));
  }, []);

  useEffect(() => {
    refreshFestival();
    window.addEventListener('festival-updated', refreshFestival);
    return () => window.removeEventListener('festival-updated', refreshFestival);
  }, [refreshFestival]);

  return (
    <div className="app-shell">
      <Navbar />
      <div className="festival-bar">
        <span className="live-dot" /> FESTIVAL CLOCK
        <span>{festival?.festivalClock ? formatClock(festival.festivalClock) : 'Not configured'}</span>
        <span className="timezone">PKT · Asia/Karachi</span>
      </div>
      <main><Outlet /></main>
      <footer className="footer"><span>University Technology Festival</span><span>Build what’s next. · PKT</span></footer>
    </div>
  );
}
