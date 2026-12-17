import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/forms/AuthLayout.jsx';
import Field from '../components/common/Field.jsx';
import Notice from '../components/common/Notice.jsx';
import useAuth from '../hooks/useAuth.js';
import { errorMessage } from '../services/api.js';
import { roleHome } from '../utils/routes.js';

export default function SignInPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = await auth.signIn(form);
      navigate(roleHome(user.role), { replace: true });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout eyebrow="WELCOME BACK" title="Sign In" subtitle="Sign in to access your festival account.">
      <form className="form-stack" onSubmit={submit}>
        <Notice message={error} />
        <Field label="Email address" type="email" autoComplete="email" required value={form.email} onChange={(value) => setForm({ ...form, email: value })} />
        <Field label="Password" type="password" autoComplete="current-password" required value={form.password} onChange={(value) => setForm({ ...form, password: value })} />
        <button className="button button-dark button-wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign In'} <ArrowRight size={17} /></button>
        <p className="form-footnote">New to the festival? <Link to="/register">Register</Link></p>
      </form>
    </AuthLayout>
  );
}
