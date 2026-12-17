import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/forms/AuthLayout.jsx';
import Field from '../components/common/Field.jsx';
import Notice from '../components/common/Notice.jsx';
import useAuth from '../hooks/useAuth.js';
import { errorMessage } from '../services/api.js';

export default function RegisterPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', university: '', division: 'A' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await auth.register(form);
      setSuccess('Participant account created. You can now Sign In.');
      setTimeout(() => navigate('/sign-in'), 900);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout eyebrow="JOIN THE FESTIVAL" title="Register" subtitle="Create a participant account to explore the programme.">
      <form className="form-stack" onSubmit={submit}>
        <Notice message={error} />
        <Notice message={success} type="success" />
        <Field label="Full name" autoComplete="name" required value={form.name} onChange={(value) => setForm({ ...form, name: value })} />
        <Field label="Email address" type="email" autoComplete="email" required value={form.email} onChange={(value) => setForm({ ...form, email: value })} />
        <Field label="Password" type="password" autoComplete="new-password" minLength={10} required value={form.password} onChange={(value) => setForm({ ...form, password: value })} hint="Use at least 10 characters." />
        <Field label="University" required value={form.university} onChange={(value) => setForm({ ...form, university: value })} />
        <label className="field">
          <span>Academic division</span>
          <select value={form.division} onChange={(event) => setForm({ ...form, division: event.target.value })}><option>A</option><option>B</option><option>C</option></select>
        </label>
        <button className="button button-dark button-wide" disabled={busy}>{busy ? 'Creating account…' : 'Register'} <ArrowRight size={17} /></button>
        <p className="form-footnote">Already registered? <Link to="/sign-in">Sign In</Link></p>
      </form>
    </AuthLayout>
  );
}
