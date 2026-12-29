import { useState } from 'react';
import { Pin, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDateTime } from '../lib/format.js';
import { Badge, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Textarea, useAction, useToast } from '../components/ui.jsx';

function NoticeForm({ onClose, onDone }) {
  const { user } = useAuth();
  const depts = useLoad(() => api('/departments'), []);
  const { busy, run } = useAction();
  const hod = user.role === 'hod';
  const [f, setF] = useState({ title: '', body: '', audience: hod ? 'department' : 'all', department_id: '', pinned: false, expires: '' });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const body = { title: f.title, body: f.body, audience: f.audience, pinned: f.pinned, expires_at: f.expires ? new Date(f.expires + 'T23:59:00').toISOString() : null, ...(f.audience === 'department' && !hod ? { department_id: Number(f.department_id) } : {}) };
    const ok = await run(async () => { try { await api('/announcements', { method: 'POST', body }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Notice posted');
    if (ok) { onDone(); onClose(); }
  };
  return (
    <Modal title="Post a notice" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Title" error={errors.title}><Input value={f.title} maxLength={120} onChange={set('title')} /></Field>
        <Field label="Notice" error={errors.body}><Textarea rows={5} value={f.body} maxLength={2000} onChange={set('body')} /></Field>
        <Field label="Who should see it?" error={errors.audience}>
          <Select value={f.audience} onChange={set('audience')} disabled={hod}>
            {!hod && <><option value="all">Everyone</option><option value="students">All students</option><option value="staff">All staff</option></>}
            <option value="department">{hod ? 'My department' : 'One department'}</option>
          </Select>
        </Field>
        {f.audience === 'department' && !hod && <Field label="Department" error={errors.department_id}><Select value={f.department_id} onChange={set('department_id')}><option value="">Choose</option>{(depts.data?.departments || []).filter((d) => d.kind === 'academic').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>}
        <div className="grid grid-cols-2 items-end gap-3">
          <Field label="Hide after (optional)"><Input type="date" value={f.expires} onChange={set('expires')} /></Field>
          <label className="flex min-h-[44px] items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.pinned} onChange={set('pinned')} /> Pin to the top</label>
        </div>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Post notice</Submit></div>
      </form>
    </Modal>
  );
}

export default function Notices() {
  const { user } = useAuth();
  const toast = useToast();
  const canPost = ['campus_admin', 'super_admin', 'hod'].includes(user.role);
  const { data, error, loading, reload } = useLoad(() => api('/announcements'), []);
  const [form, setForm] = useState(false);
  const remove = async (n) => { if (!window.confirm('Remove this notice?')) return; try { await api(`/announcements/${n.id}`, { method: 'DELETE' }); toast('Notice removed'); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const label = { all: 'Everyone', students: 'Students', staff: 'Staff', department: 'Department' };
  return (
    <>
      <PageHeader title="Notice board" subtitle="Announcements from the college and your department" actions={canPost && <button className="btn-primary" onClick={() => setForm(true)}><Plus className="h-4 w-4" aria-hidden /> Post a notice</button>} />
      <ErrorBanner error={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : !data?.announcements.length ? <div className="card"><Empty title="No notices right now" /></div> : (
        <div className="space-y-3">{data.announcements.map((n) => (
          <article key={n.id} className="card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h2 className="text-lg font-semibold text-primary">{n.pinned && <Pin className="mr-1 inline h-4 w-4 text-accent" aria-label="Pinned" />}{n.title}</h2>
                <p className="text-xs text-ink-soft">{n.author_name} · {fmtDateTime(n.created_at)}</p></div>
              <div className="flex items-center gap-2"><Badge tone="info" label={n.audience === 'department' ? n.department_name : label[n.audience]} />
                {canPost && (n.created_by === user.id || user.role !== 'hod') && <button className="btn-ghost btn-sm text-bad" onClick={() => remove(n)} aria-label="Remove notice"><Trash2 className="h-4 w-4" /></button>}</div>
            </div>
            <p className="mt-3 whitespace-pre-line">{n.body}</p>
          </article>))}</div>
      )}
      {form && <NoticeForm onClose={() => setForm(false)} onDone={reload} />}
    </>
  );
}
