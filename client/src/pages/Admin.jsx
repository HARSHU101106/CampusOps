import { useState } from 'react';
import { KeyRound, Plus, Search } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad, useTab } from '../lib/hooks.js';
import { ROLE_LABEL } from '../lib/format.js';
import MapPicker from '../components/MapPicker.jsx';
import { Badge, DataTable, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Tabs, useAction, useToast } from '../components/ui.jsx';

const ROLES = Object.keys(ROLE_LABEL);

function UserModal({ user, depts, onClose, onDone }) {
  const { busy, run } = useAction();
  const edit = !!user;
  const [f, setF] = useState(user ? { name: user.name, email: user.email, role: user.role, department_id: user.department_id || '', roll_no: user.roll_no || '', year: user.year || '', phone: user.phone || '' } : { name: '', email: '', password: '', role: 'student', department_id: '', roll_no: '', year: '', phone: '' });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const needsDept = ['hod', 'faculty', 'student', 'event_coordinator', 'maintenance'].includes(f.role);
  const deptList = (depts || []).filter((d) => (f.role === 'maintenance' ? d.kind === 'service' : d.kind === 'academic'));
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const body = { name: f.name, email: f.email, role: f.role, department_id: needsDept && f.department_id ? Number(f.department_id) : null, roll_no: f.role === 'student' ? f.roll_no : null, year: f.role === 'student' && f.year ? Number(f.year) : null, phone: f.phone || null, ...(edit ? {} : { password: f.password }) };
    const ok = await run(async () => { try { await api(edit ? `/users/${user.id}` : '/users', { method: edit ? 'PATCH' : 'POST', body }); } catch (err) { setErrors(err.fields || {}); throw err; } }, edit ? 'User updated' : 'User created');
    if (ok) { onDone(); onClose(); }
  };
  return (
    <Modal title={edit ? 'Edit user' : 'Add a user'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" error={errors.name}><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="Email" error={errors.email}><Input type="email" value={f.email} onChange={set('email')} /></Field>
        {!edit && <Field label="Temporary password" error={errors.password} hint="At least 8 characters. Ask the user to change it after signing in."><Input type="text" autoComplete="off" value={f.password} onChange={set('password')} /></Field>}
        <Field label="Role" error={errors.role}><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value, department_id: '' })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
        {needsDept && <Field label={f.role === 'maintenance' ? 'Service department' : 'Department'} error={errors.department_id}><Select value={f.department_id} onChange={set('department_id')}><option value="">Choose</option>{deptList.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
        {f.role === 'student' && <div className="grid grid-cols-2 gap-3"><Field label="Roll number" error={errors.roll_no}><Input value={f.roll_no} onChange={set('roll_no')} /></Field><Field label="Year" error={errors.year}><Input type="number" min="1" max="6" value={f.year} onChange={set('year')} /></Field></div>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>{edit ? 'Save changes' : 'Create user'}</Submit></div>
      </form>
    </Modal>
  );
}

function ResetModal({ user, onClose }) {
  const { busy, run } = useAction();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  return (
    <Modal title={`Reset password: ${user.name}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); const ok = await run(async () => { try { await api(`/users/${user.id}/reset-password`, { method: 'POST', body: { password: pw } }); } catch (x) { setErr(x.fields?.password || x.message); throw x; } }, 'Password reset'); if (ok) onClose(); }}>
        <Field label="New temporary password" error={err} hint="Share it with the user privately."><Input type="text" autoComplete="off" value={pw} onChange={(e) => { setPw(e.target.value); setErr(''); }} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Reset password</Submit></div>
      </form>
    </Modal>
  );
}

function Users({ depts }) {
  const { user: me } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ q: '', role: '' });
  const [modal, setModal] = useState(null);
  const [reset, setReset] = useState(null);
  const { data, error, loading, reload } = useLoad(() => api(`/users${qs(f)}`), [f.q, f.role]);
  const toggle = async (u) => { try { await api(`/users/${u.id}`, { method: 'PATCH', body: { active: !u.active } }); toast(u.active ? 'Account disabled' : 'Account enabled'); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="min-w-[200px] flex-1"><Field label="Search"><div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-soft" aria-hidden /><Input className="pl-9" placeholder="Name, email or roll no" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div></Field></div>
        <div className="w-52"><Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field></div>
        <button className="btn-primary" onClick={() => setModal({})}><Plus className="h-4 w-4" aria-hidden /> Add user</button>
      </div>
      <ErrorBanner error={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : <DataTable rows={data?.users} columns={[
        { key: 'name', label: 'Name', render: (u) => <><div className="font-medium">{u.name}</div><div className="text-xs text-ink-soft">{u.email}</div></> },
        { key: 'role', label: 'Role', render: (u) => ROLE_LABEL[u.role] }, { key: 'department_name', label: 'Department' },
        { key: 'roll_no', label: 'Roll no', render: (u) => <span className="font-mono">{u.roll_no || '–'}</span> },
        { key: 'active', label: 'Status', render: (u) => <Badge status={u.active ? 'approved' : 'cancelled'} label={u.active ? 'Active' : 'Disabled'} /> },
        { key: 'act', label: 'Action', hideLabel: true, render: (u) => <div className="flex flex-wrap gap-2"><button className="btn-secondary btn-sm" onClick={() => setModal(u)}>Edit</button><button className="btn-ghost btn-sm" onClick={() => setReset(u)} aria-label={`Reset password for ${u.name}`}><KeyRound className="h-4 w-4" /></button>{u.id !== me.id && <button className="btn-ghost btn-sm" onClick={() => toggle(u)}>{u.active ? 'Disable' : 'Enable'}</button>}</div> },
      ]} />}
      {modal && <UserModal user={modal.id ? modal : null} depts={depts} onClose={() => setModal(null)} onDone={reload} />}
      {reset && <ResetModal user={reset} onClose={() => setReset(null)} />}
    </>
  );
}

function Departments({ depts, reload }) {
  const { busy, run } = useAction();
  const [f, setF] = useState({ name: '', code: '', kind: 'academic' });
  const [errors, setErrors] = useState({});
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const ok = await run(async () => { try { await api('/departments', { method: 'POST', body: f }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Department added');
    if (ok) { setF({ name: '', code: '', kind: 'academic' }); reload(); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2"><DataTable rows={depts} columns={[{ key: 'name', label: 'Department' }, { key: 'code', label: 'Code', render: (d) => <span className="font-mono">{d.code}</span> }, { key: 'kind', label: 'Type', render: (d) => (d.kind === 'service' ? 'Service (maintenance)' : 'Academic') }]} /></div>
      <form onSubmit={submit} className="card h-fit space-y-3" noValidate>
        <h2 className="font-semibold text-primary">Add a department</h2>
        <Field label="Name" error={errors.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Short code" error={errors.code}><Input value={f.code} maxLength={10} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Type"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="academic">Academic</option><option value="service">Service (maintenance)</option></Select></Field>
        <Submit busy={busy}>Add department</Submit>
      </form>
    </div>
  );
}

function Geofence() {
  const { settings, reloadSettings } = useAuth();
  const { busy, run } = useAction();
  const g = settings?.geofence || { lat: 13.0827, lng: 80.2707, radius_m: 300 };
  const [f, setF] = useState({ lat: g.lat, lng: g.lng, radius_m: g.radius_m });
  const [error, setError] = useState('');
  const valid = Number.isFinite(Number(f.lat)) && Number.isFinite(Number(f.lng));
  const submit = async (e) => {
    e.preventDefault(); setError('');
    const ok = await run(async () => { try { await api('/settings/geofence', { method: 'PUT', body: { lat: Number(f.lat), lng: Number(f.lng), radius_m: Number(f.radius_m) } }); } catch (x) { setError(x.fields?.radius_m || x.message); throw x; } }, 'Campus boundary saved');
    if (ok) reloadSettings();
  };
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="lg:col-span-2 space-y-2">
        {valid && <MapPicker lat={Number(f.lat)} lng={Number(f.lng)} radius={Number(f.radius_m) || 100} onPick={(lat, lng) => setF((s) => ({ ...s, lat: +lat.toFixed(6), lng: +lng.toFixed(6) }))} height={420} />}
        <p className="text-sm text-ink-soft">Click the map to move the centre of the campus. Students can request gate passes only while inside the green circle.</p>
      </div>
      <form onSubmit={submit} className="card h-fit space-y-3" noValidate>
        <h2 className="font-semibold text-primary">Campus boundary</h2>
        <Field label="Centre latitude"><Input type="number" step="any" value={f.lat} onChange={(e) => setF({ ...f, lat: e.target.value })} /></Field>
        <Field label="Centre longitude"><Input type="number" step="any" value={f.lng} onChange={(e) => setF({ ...f, lng: e.target.value })} /></Field>
        <Field label="Radius (metres)" error={error} hint="Between 50 and 5000. Add a margin of about 50 m for GPS drift."><Input type="number" min="50" max="5000" value={f.radius_m} onChange={(e) => setF({ ...f, radius_m: e.target.value })} /></Field>
        <Submit busy={busy}>Save boundary</Submit>
      </form>
    </div>
  );
}

export default function Admin() {
  const [tab, setTab] = useTab(['users', 'departments', 'geofence'], 'users');
  const depts = useLoad(() => api('/departments'), []);
  return (
    <>
      <PageHeader title="Administration" subtitle="Manage accounts, departments and the campus boundary." />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'users', label: 'Users' }, { key: 'departments', label: 'Departments' }, { key: 'geofence', label: 'Campus boundary' }]} />
      {tab === 'users' && <Users depts={depts.data?.departments} />}
      {tab === 'departments' && <Departments depts={depts.data?.departments} reload={depts.reload} />}
      {tab === 'geofence' && <Geofence />}
    </>
  );
}
