import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { ROLE_LABEL } from '../lib/format.js';
import { Field, Input, PageHeader, Submit, useAction } from '../components/ui.jsx';

export default function Profile() {
  const { user, logout } = useAuth();
  const { busy, run } = useAction();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    if (f.next !== f.confirm) return setErrors({ confirm: 'The new passwords do not match' });
    const ok = await run(async () => { try { await api('/auth/change-password', { method: 'POST', body: { current: f.current, next: f.next } }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Password changed');
    if (ok) setF({ current: '', next: '', confirm: '' });
  };
  const rows = [['Name', user.name], ['Email', user.email], ['Role', ROLE_LABEL[user.role]], ['Department', user.department_name], ['Roll number', user.roll_no], ['Year', user.year]].filter(([, v]) => v);
  return (
    <>
      <PageHeader title="Profile" />
      <div className="grid gap-4 md:grid-cols-2">
        <dl className="card space-y-3 text-sm">{rows.map(([k, v]) => <div key={k}><dt className="text-ink-soft">{k}</dt><dd className="font-medium">{v}</dd></div>)}<button className="btn-secondary md:hidden" onClick={logout}>Sign out</button></dl>
        <form onSubmit={submit} className="card space-y-4" noValidate>
          <h2 className="font-semibold text-primary">Change password</h2>
          <Field label="Current password" error={errors.current}><Input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
          <Field label="New password" error={errors.next} hint="At least 8 characters"><Input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
          <Field label="Confirm new password" error={errors.confirm}><Input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
          <Submit busy={busy}>Change password</Submit>
        </form>
      </div>
    </>
  );
}
