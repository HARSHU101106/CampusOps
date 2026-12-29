import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ImagePlus, Plus } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad, useTab } from '../lib/hooks.js';
import { fmtDateTime, titleCase, CAMPUS_BLOCKS } from '../lib/format.js';
import { Badge, DataTable, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Tabs, Textarea, useAction, useToast } from '../components/ui.jsx';

const RAISERS = ['student', 'faculty', 'hod', 'campus_admin', 'security', 'event_coordinator', 'maintenance'];
const CATEGORIES = ['electrical', 'plumbing', 'housekeeping', 'it', 'civil', 'hostel', 'library', 'sports', 'other'];
const CAT_LABEL = { it: 'IT / Lab Support', civil: 'Civil / Furniture', hostel: 'Girls Hostel', library: 'Central Library (GJB)', sports: 'Indoor Stadium / Sports' };
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];

function RaiseModal({ onClose, onDone }) {
  const { busy, run } = useAction();
  const [f, setF] = useState({ title: '', description: '', category: '', priority: 'medium', block: '', location: '' });
  const [file, setFile] = useState(null);
  const [fileErr, setFileErr] = useState('');
  const [errors, setErrors] = useState({});
  const pick = (e) => {
    const x = e.target.files[0];
    setFileErr('');
    if (!x) return setFile(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(x.type)) { setFile(null); return setFileErr('Choose a JPG, PNG or WebP image'); }
    if (x.size > 3 * 1024 * 1024) { setFile(null); return setFileErr('Photo must be 3 MB or smaller'); }
    setFile(x);
  };
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const form = new FormData();
    Object.entries(f).forEach(([k, v]) => v && form.append(k, v));
    if (file) form.append('photo', file);
    const r = await run(async () => { try { return await api('/complaints', { method: 'POST', form }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Complaint registered');
    if (r) { onDone(); onClose(); }
  };
  return (
    <Modal title="Register a complaint" onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="What is the problem?" error={errors.title}><Input value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Projector not turning on" /></Field>
        <Field label="Details" error={errors.description}><Textarea rows={4} value={f.description} maxLength={1500} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category" error={errors.category}><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Choose</option>{CATEGORIES.map((c) => <option key={c} value={c}>{CAT_LABEL[c] || titleCase(c)}</option>)}</Select></Field>
          <Field label="Priority" error={errors.priority}><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{PRIORITIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
          <Field label="Block / Campus Zone" error={errors.block}><Select value={f.block} onChange={(e) => setF({ ...f, block: e.target.value })}><option value="">Select block</option>{CAMPUS_BLOCKS.map((b) => <option key={b} value={b}>{b}</option>)}</Select></Field>
          <Field label="Room / Exact Location" error={errors.location}><Input value={f.location} maxLength={120} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. M3, S12, A4, GJB-SH1" /></Field>
        </div>
        <Field label="Photo (optional)" error={fileErr} hint="JPG, PNG or WebP, up to 3 MB. A photo helps the repair team find the problem faster.">
          <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={pick} className="input py-2 file:mr-3 file:rounded file:border-0 file:bg-primary-soft file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-primary" />
        </Field>
        <p className="flex items-center gap-2 text-xs text-ink-soft"><ImagePlus className="h-4 w-4" aria-hidden /> It is sent to the right department automatically, based on the category.</p>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Register complaint</Submit></div>
      </form>
    </Modal>
  );
}

function Report() {
  const { data, error, loading } = useLoad(() => api('/complaints/report'), []);
  const total = (rows) => (rows || []).reduce((a, r) => a + r.n, 0);
  const Bars = ({ title, rows, label }) => {
    const max = Math.max(1, ...(rows || []).map((r) => r.n));
    return (
      <div className="card"><h3 className="mb-3 font-semibold text-primary">{title}</h3>
        {!rows?.length ? <p className="text-sm text-ink-soft">No data</p> : <ul className="space-y-2">{rows.map((r) => <li key={r.key} className="text-sm"><div className="mb-1 flex justify-between"><span>{label ? label(r.key) : titleCase(r.key)}</span><b className="tabular-nums">{r.n}</b></div><div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-accent" style={{ width: `${(r.n / max) * 100}%` }} /></div></li>)}</ul>}</div>
    );
  };
  if (loading) return <Spinner />;
  return (
    <>
      <ErrorBanner error={error} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="card"><div className="text-3xl font-semibold text-primary">{total(data?.by_status)}</div><div className="text-sm text-ink-soft">Total complaints</div></div>
        <div className="card"><div className="text-3xl font-semibold text-primary">{data?.avg_resolution_hours ?? '–'}</div><div className="text-sm text-ink-soft">Average hours to resolve</div></div>
        <a className="btn-secondary col-span-2 !min-h-[80px] sm:col-span-1" href="/api/complaints/report?format=csv"><Download className="h-4 w-4" aria-hidden /> Download full report (CSV)</a>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Bars title="By status" rows={data?.by_status} /><Bars title="By priority" rows={data?.by_priority} /><Bars title="By category" rows={data?.by_category} label={(k) => CAT_LABEL[k] || titleCase(k)} /><Bars title="By department" rows={data?.by_department} label={(k) => k} />
      </div>
    </>
  );
}

export default function Complaints() {
  const { user } = useAuth();
  const canRaise = RAISERS.includes(user.role);
  const isWorker = user.role === 'maintenance';
  const canReport = ['campus_admin', 'super_admin', 'hod'].includes(user.role);
  const isStudent = user.role === 'student';
  const tabs = [isWorker ? 'queue' : isStudent ? 'mine' : 'all', ...(canRaise && !isWorker && !isStudent ? ['mine'] : []), ...(canReport ? ['report'] : [])];
  const [tab, setTab] = useTab(tabs, tabs[0]);
  const [f, setF] = useState({ status: '', priority: '', category: '' });
  const [modal, setModal] = useState(false);
  const params = { ...f, mine: tab === 'mine' ? 'true' : '' };
  const list = useLoad(() => (tab === 'report' ? Promise.resolve({ complaints: [] }) : api(`/complaints${qs(params)}`)), [tab, f.status, f.priority, f.category]);
  const cols = [
    { key: 'title', label: 'Complaint', render: (c) => <><Link className="font-medium text-secondary hover:underline" to={`/complaints/${c.id}`}>{c.title}</Link><div className="text-xs text-ink-soft">{c.location || 'No location'} · {titleCase(c.category)}</div></> },
    { key: 'priority', label: 'Priority', render: (c) => <Badge status={c.priority} /> },
    { key: 'status', label: 'Status', render: (c) => <Badge status={c.status} /> },
    { key: 'dept', label: 'Department', render: (c) => <>{c.department_name || 'Unassigned'}{c.assigned_to_name && <div className="text-xs text-ink-soft">{c.assigned_to_name}</div>}</> },
    { key: 'raised', label: 'Raised', render: (c) => <>{c.raised_by_name}<div className="text-xs text-ink-soft">{fmtDateTime(c.created_at)}</div></> },
  ];
  return (
    <>
      <PageHeader title="Complaints" subtitle={isWorker ? 'Jobs for your department. Open one to update its progress.' : isStudent ? 'Report a problem in your classroom, lab or campus and follow it until it is fixed.' : 'Report problems around campus and follow them until they are fixed.'} actions={canRaise && <button className="btn-primary" onClick={() => setModal(true)}><Plus className="h-4 w-4" aria-hidden /> Register complaint</button>} />
      <Tabs value={tab} onChange={setTab} tabs={tabs.map((k) => ({ key: k, label: { all: 'All complaints', queue: 'My queue', mine: isStudent ? 'My complaints' : 'Raised by me', report: 'Reports' }[k] }))} />
      {tab === 'report' ? <Report /> : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Any</option>{['open', 'assigned', 'in_progress', 'resolved', 'closed'].map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></Field>
            <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="">Any</option>{PRIORITIES.map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}</Select></Field>
            <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Any</option>{CATEGORIES.map((s) => <option key={s} value={s}>{CAT_LABEL[s] || titleCase(s)}</option>)}</Select></Field>
          </div>
          <ErrorBanner error={list.error} onRetry={list.reload} />
          {list.loading && !list.data ? <Spinner /> : <DataTable columns={cols} rows={list.data?.complaints} empty={<div className="card"><Empty title="No complaints found" hint={canRaise ? 'Use "Register complaint" to report a problem.' : ''} /></div>} />}
        </>
      )}
      {modal && <RaiseModal onClose={() => setModal(false)} onDone={list.reload} />}
    </>
  );
}
