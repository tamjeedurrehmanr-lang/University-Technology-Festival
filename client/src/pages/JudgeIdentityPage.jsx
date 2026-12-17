import { ShieldCheck } from 'lucide-react';
import PageIntro from '../components/common/PageIntro.jsx';
import useAuth from '../hooks/useAuth.js';

export default function JudgeIdentityPage() {
  const { user } = useAuth();

  return (
    <div className="page-wrap narrow-wrap">
      <PageIntro eyebrow="JUDGE ACCOUNT" title="Account Identity" description="Your account access is limited to this identity view." />
      <div className="identity-card">
        <span className="identity-icon"><ShieldCheck size={28} /></span>
        <span className="eyebrow">SIGNED IN AS JUDGE</span>
        <h2>{user.name}</h2>
        <p>{user.email}</p>
        <span className="role-pill">Judge</span>
        <div className="identity-note">Judge accounts do not have organizer or administrator permissions.</div>
      </div>
    </div>
  );
}
