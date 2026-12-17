import { useEffect, useState } from 'react';
import { Search, Users } from 'lucide-react';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import { getUsers } from '../services/userService.js';
import { errorMessage } from '../services/api.js';

export default function UsersPage() {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      getUsers({ search: search.trim(), role })
        .then((data) => { setUsers(data); setError(''); })
        .catch((reason) => setError(errorMessage(reason)));
    }, 150);
    return () => clearTimeout(timer);
  }, [search, role]);

  return (
    <div className="page-wrap">
      <PageIntro eyebrow="ACCESS DIRECTORY" title="Users" description="Find festival accounts and review their access roles." />
      <div className="management-tools">
        <label className="search-field"><Search size={17} /><input placeholder="Search name or email…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select aria-label="Filter users by role" value={role} onChange={(event) => setRole(event.target.value)}><option value="">All roles</option><option>Participant</option><option>Organizer</option><option>Judge</option><option>Admin</option></select>
      </div>
      <Notice message={error} />
      <p className="results-line"><strong>{users.length}</strong> users</p>
      {users.length ? (
        <div className="users-table-wrap">
          <table className="users-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>University</th><th>Division</th></tr></thead>
            <tbody>{users.map((user) => (
              <tr key={user.id}>
                <td data-label="Name">{user.name}</td>
                <td data-label="Email">{user.email}</td>
                <td data-label="Role"><span className="role-pill">{user.role}</span></td>
                <td data-label="University">{user.university || '—'}</td>
                <td data-label="Division">{user.division || '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="empty-panel empty-large"><Users size={26} /><h2>No users found</h2><p>Try another name, email, or role filter.</p></div>
      )}
    </div>
  );
}
