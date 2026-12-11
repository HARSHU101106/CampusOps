import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDateTime, titleCase } from '../lib/format.js';
import { Badge, ErrorBanner, Field, Select, Spinner, Submit, Textarea, useAction, useToast } from '../components/ui.jsx';

function Assign({ c, onDone }) {
  const { busy, run } = useAction();
  const depts = useLoad(() => api('/departments'), []);
  const staff = useLoad(() => api('/maintenance-staff'), []);
  const [f, setF] = useState({ department_id: c.department_id || '', assigned_to: c.assigned_to || '', priority: c.priority });
  const people = (staff.data?.staff || []).filter((s) => !f.department_id || s.department_id === Number(f.department_id));
  const submit = async (e) => {
    e.preventDefault();
    const ok = await run(() => api(`/complaints/${c.id}/assign`, { method: 'PATCH', body: { department_id: f.department_id ? Number(f.department_id) : null, assigned_to: f.assigned_to ? Number(f.assigned_to) : null, priority: f.priority } }), 'Assignment saved');
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="card space-y-3">
      <h2 className="font-semibold text-primary">Assign and prioritise</h2>
      <Field label="Department"><Select value={f.department_id} onChange={(e) => setF({ ...f, department_id: e.target.value, assigned_to: '' })}><option value="">Unassigned</option>{(depts.data?.departments || []).filter((d) => d.kind === 'service').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
      <Field label="Staff member"><Select value={f.assigned_to} onChange={(e) => setF({ ...f, assigned_to: e.target.value })}><option value="">Anyone in the department</option>{people.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.active_jobs} active)</option>)}</Select></Field>
      <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>{['low', 'medium', 'high', 'urgent'].map((p) => <option key={p} value={p}>{titleCase(p)}</option>)}</Select></Field>
      <Submit busy={busy}>Save assignment</Submit>
    </form>
  );
}

function UpdateForm({ c, status, label, noteRequired, cls = 'btn-primary', onDone }) {
  const { busy, run } = useAction();
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(false);
  if (!open) return <button className={cls} onClick={() => setOpen(true)}>{label}</button>;
  return (
    <form className="space-y-2" onSubmit={async (e) => { e.preventDefault(); if (noteRequired && !note.trim()) return setErr('Describe what was done'); const ok = await run(() => api(`/complaints/${c.id}/status`, { method: 'PATCH', body: { status, note } }), 'Updated'); if (ok) { setOpen(false); setNote(''); onDone(); } }}>
      <Field label={noteRequired ? 'What was done?' : 'Note (optional)'} error={err}><Textarea rows={2} value={note} maxLength={500} onChange={(e) => { setNote(e.target.value); setErr(''); }} /></Field>
      <div className="flex gap-2"><Submit busy={busy} className={cls}>{label}</Submit><button type="button" className="btn-ghost" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

export default function ComplaintDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api(`/complaints/${id}`), [id]);
  if (loading && !data) return <Spinner />;
  const back = <Link to="/complaints" className="mb-4 inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-secondary"><ArrowLeft className="h-4 w-4" aria-hidden /> All complaints</Link>;
  if (error) return <>{back}<ErrorBanner error={error} onRetry={reload} /></>;
  const { complaint: c, updates } = data;
  const admin = ['campus_admin', 'super_admin'].includes(user.role);
  const worker = user.role === 'maintenance';
  const raiser = c.raised_by === user.id;
  const live = ['open', 'assigned', 'in_progress'].includes(c.status);
  return (
    <>
      {back}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <div>
            <div className="mb-2 flex flex-wrap gap-2"><Badge status={c.status} /><Badge status={c.priority} label={`${titleCase(c.priority)} priority`} /></div>
            <h1 className="text-2xl font-semibold text-primary">{c.title}</h1>
            <p className="mt-1 text-sm text-ink-soft">{titleCase(c.category)} · {c.location || 'No location'} · raised by {c.raised_by_name} on {fmtDateTime(c.created_at)}</p>
            <p className="mt-4 whitespace-pre-line">{c.description}</p>
            {c.photo_file && <a href={`/api/files/${c.photo_file}`} target="_blank" rel="noreferrer"><img src={`/api/files/${c.photo_file}`} alt="Photo attached to the complaint" className="mt-4 max-h-72 rounded border border-line" /></a>}
            {c.resolution_note && <div className="mt-4 rounded bg-ok-soft p-3 text-sm text-ok"><b>Resolution:</b> {c.resolution_note}</div>}
          </div>
          <section><h2 className="mb-3 font-semibold text-primary">Progress</h2>
            <ol className="space-y-3 border-l-2 border-line pl-4">
              {updates.map((u) => <li key={u.id} className="relative text-sm"><span className="absolute -left-[22px] top-1.5 h-3 w-3 rounded-full bg-accent" aria-hidden /><div className="flex flex-wrap items-center gap-2"><Badge status={u.status} /><span className="text-ink-soft">{u.user_name} · {fmtDateTime(u.created_at)}</span></div>{u.note && <p className="mt-1">{u.note}</p>}</li>)}
            </ol>
          </section>
        </div>
        <div className="space-y-4">
          <div className="card text-sm"><div className="text-ink-soft">Department</div><div className="font-medium">{c.department_name || 'Not assigned yet'}</div><div className="mt-2 text-ink-soft">Assigned to</div><div className="font-medium">{c.assigned_to_name || 'Nobody yet'}</div></div>
          {(worker || admin) && live && <div className="card space-y-3"><h2 className="font-semibold text-primary">Update progress</h2>
            {c.status !== 'in_progress' && <UpdateForm c={c} status="in_progress" label="Start work" cls="btn-secondary" onDone={reload} />}
            <UpdateForm c={c} status="resolved" label="Mark resolved" noteRequired onDone={reload} /></div>}
          {admin && live && <Assign c={c} onDone={reload} />}
          {raiser && c.status === 'resolved' && <div className="card space-y-3"><h2 className="font-semibold text-primary">Is it fixed?</h2><UpdateForm c={c} status="closed" label="Yes, close it" cls="btn-accent" onDone={reload} /><UpdateForm c={c} status="open" label="No, reopen" cls="btn-secondary" noteRequired onDone={reload} /></div>}
          {admin && c.status === 'resolved' && <UpdateForm c={c} status="closed" label="Close complaint" cls="btn-secondary" onDone={reload} />}
        </div>
      </div>
    </>
  );
}
