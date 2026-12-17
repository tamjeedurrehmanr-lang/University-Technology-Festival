import { useState } from 'react';
import { Check } from 'lucide-react';
import Field from '../components/common/Field.jsx';
import Notice from '../components/common/Notice.jsx';
import PageIntro from '../components/common/PageIntro.jsx';
import Panel from '../components/common/Panel.jsx';
import useAuth from '../hooks/useAuth.js';
import { updateMyProfile } from '../services/userService.js';
import { errorMessage } from '../services/api.js';

export default function MyProfilePage() {
  const auth = useAuth();
  const [form, setForm] = useState({ name: auth.user.name, university: auth.user.university });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setMessage('');
    setError('');
    try {
      const user = await updateMyProfile(form);
      auth.setUser(user);
      setMessage('Profile saved.');
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };

  return (
    <div className="page-wrap narrow-wrap">
      <PageIntro eyebrow="ACCOUNT SETTINGS" title="My Profile" description="Update the participant details associated with your account." />
      <Panel title="Personal information">
        <form className="form-stack panel-content" onSubmit={submit}>
          <Notice message={error} />
          <Notice message={message} type="success" />
          <Field label="Full name" required value={form.name} onChange={(value) => setForm({ ...form, name: value })} />
          <Field label="University" required value={form.university} onChange={(value) => setForm({ ...form, university: value })} />
          <div className="readonly-fields">
            <div><span>Email address</span><strong>{auth.user.email}</strong></div>
            <div><span>Academic division</span><strong>{auth.user.division}</strong></div>
          </div>
          <button className="button button-dark">Save <Check size={16} /></button>
        </form>
      </Panel>
    </div>
  );
}
