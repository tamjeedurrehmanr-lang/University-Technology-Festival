import { useState } from 'react';
import { ArrowRight, Code2, LayoutDashboard, LogOut, Menu, ShieldCheck, Users, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import useAuth from '../../hooks/useAuth.js';
import NotificationCenter from './NotificationCenter.jsx';

const roleLinks = {
  Participant: [{ to: '/participant', label: 'Dashboard', icon: LayoutDashboard }, { to: '/profile', label: 'My Profile', icon: Users }],
  Organizer: [{ to: '/organizer', label: 'Dashboard', icon: LayoutDashboard }, { to: '/manage-events', label: 'Manage Events', icon: Code2 }],
  Admin: [{ to: '/admin', label: 'Dashboard', icon: LayoutDashboard }, { to: '/users', label: 'Users', icon: Users }],
  Judge: [{ to: '/judge', label: 'Account Identity', icon: ShieldCheck }]
};

export default function Navbar() {
  const { user, signOut } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="site-header">
      <Link className="brand" to="/" aria-label="University Technology Festival home">
        <span className="brand-mark"><Code2 size={20} /></span>
        <span>UTF<span className="brand-dot">.</span><small>TECH FESTIVAL</small></span>
      </Link>
      <div className="header-actions">
        <NotificationCenter />
        <button className="mobile-menu" onClick={() => setMenuOpen((value) => !value)} aria-label="Toggle navigation">
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <nav className={`main-nav ${menuOpen ? 'nav-open' : ''}`}>
        <Link to="/" onClick={closeMenu}>Home</Link>
        <Link to="/events" onClick={closeMenu}>Events</Link>
        {user && roleLinks[user.role]?.map(({ to, label }) => (
          <Link key={to} to={to} onClick={closeMenu}>{label}</Link>
        ))}
        {user ? (
          <button className="nav-signout" onClick={() => { signOut(); closeMenu(); }}>
            <LogOut size={15} /> Sign Out
          </button>
        ) : <>
          <Link to="/register" onClick={closeMenu}>Register</Link>
          <Link className="nav-login" to="/sign-in" onClick={closeMenu}>Sign In <ArrowRight size={15} /></Link>
        </>}
      </nav>
    </header>
  );
}
