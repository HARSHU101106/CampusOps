import { useMemo, useState } from 'react';
import { ArrowLeft, Download, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDate, titleCase } from '../lib/format.js';
import { Badge, DataTable, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Textarea, useAction, useToast } from '../components/ui.jsx';

function StudentResults() {
  const { data, error, loading, reload } = useLoad(() => api('/my-results'), []);
  if (loading && !data) return <Spinner />;
  const { results = [], summary } = data || {};
  const bySem = results.reduce((a, r) => { const k = r.semester ? `Semester ${r.semester}` : 'Other'; (a[k] ||= []).push(r); return a; }, {});
  return (
    <>
      <PageHeader title="My results" subtitle="Marks appear here as soon as your teacher publishes them." />
      <ErrorBanner error={error} onRetry={reload} />
      {!results.length ? <div className="card"><Empty title="No results published yet" hint="You will get a notification when a result is released." /></div> : (
        <>
          <div className="mb-5 grid grid-cols-3 gap-3">
            <div className="card"><div className="text-3xl font-semibold text-primary">{summary.percentage ?? '–'}{summary.percentage !== null && '%'}</div><div className="text-sm text-ink-soft">Overall</div></div>
            <div className="card"><div className="text-3xl font-semibold text-ok">{summary.passed}</div><div className="text-sm text-ink-soft">Passed</div></div>
            <div className="card"><div className={`text-3xl font-semibold ${summary.failed ? 'text-bad' : 'text-primary'}`}>{summary.failed}</div><div className="text-sm text-ink-soft">Not passed</div></div>
          </div>
          {Object.entries(bySem).map(([sem, rows]) => (
            <section key={sem} className="mb-6"><h2 className="mb-2 font-semibold text-primary">{sem}</h2>
              <DataTable rows={rows} columns={[
                { key: 'subject', label: 'Subject', render: (r) => <><div className="font-medium">{r.subject}</div><div className="text-xs text-ink-soft">{r.title} · {fmtDate(r.published_at)}</div></> },
                { key: 'marks', label: 'Marks', render: (r) => (r.absent ? 'Absent' : <span className="tabular-nums">{r.marks} / {r.max_marks}</span>) },
                { key: 'percentage', label: 'Percent', render: (r) => (r.percentage === null ? '–' : `${r.percentage}%`) },
                { key: 'class_average', label: 'Class average', render: (r) => r.class_average ?? '–' },
                { key: 'outcome', label: 'Result', render: (r) => <Badge status={r.outcome === 'pass' ? 'approved' : r.outcome === 'fail' ? 'rejected' : 'cancelled'} label={titleCase(r.outcome)} /> },
                { key: 'remarks', label: 'Remarks' },
              ]} /></section>))}
        </>
      )}
    </>
  );
}

function CreateModal({ onClose, onDone }) {
  const { busy, run } = useAction();
  const [f, setF] = useState({ title: '', subject: '', year: 1, semester: '', max_marks: 50, pass_marks: 20 });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const r = await run(async () => { try { return await api('/assessments', { method: 'POST', body: { ...f, year: Number(f.year), semester: f.semester ? Number(f.semester) : null, max_marks: Number(f.max_marks), pass_marks: Number(f.pass_marks) } }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Created. Now enter the marks.');
    if (r) { onDone(r.id); onClose(); }
  };
  return (
    <Modal title="New assessment" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Title" error={errors.title}><Input value={f.title} onChange={set('title')} placeholder="Internal Test 1" /></Field>
        <Field label="Subject" error={errors.subject}><Input value={f.subject} onChange={set('subject')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Class (year)" error={errors.year}><Select value={f.year} onChange={set('year')}>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Select></Field>
          <Field label="Semester" error={errors.semester}><Select value={f.semester} onChange={set('semester')}><option value="">Not set</option>{[1, 2, 3, 4, 5, 6, 7, 8].map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
          <Field label="Maximum marks" error={errors.max_marks}><Input type="number" min="1" value={f.max_marks} onChange={set('max_marks')} /></Field>
          <Field label="Pass marks" error={errors.pass_marks}><Input type="number" min="0" value={f.pass_marks} onChange={set('pass_marks')} /></Field>
        </div>
        <p className="text-xs text-ink-soft">It is created for the students of your own department in the chosen year.</p>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Create</Submit></div>
      </form>
    </Modal>
  );
}

function Entry({ id, onBack }) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api(`/assessments/${id}`), [id]);
  const { busy, run } = useAction();
  const [edits, setEdits] = useState({});
  const [paste, setPaste] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const rows = useMemo(() => (data?.students || []).map((s) => ({ ...s, ...(edits[s.student_id] || {}) })), [data, edits]);
  if (loading && !data) return <Spinner />;
  if (error) return <><button className="btn-ghost mb-3" onClick={onBack}><ArrowLeft className="h-4 w-4" aria-hidden /> Back</button><ErrorBanner error={error} onRetry={reload} /></>;
  const { assessment: a, stats, can_edit } = data;
  const published = a.status === 'published';
  const editable = can_edit && !published;
  const set = (sid, patch) => setEdits((e) => ({ ...e, [sid]: { ...(e[sid] || {}), ...patch } }));
  const bad = (r) => r.marks !== null && r.marks !== '' && (Number(r.marks) < 0 || Number(r.marks) > a.max_marks);
  const dirty = Object.keys(edits).length > 0;
  const save = async () => {
    if (rows.some(bad)) return toast(`Marks must be between 0 and ${a.max_marks}`, 'bad');
    const scores = Object.keys(edits).map((sid) => { const r = rows.find((x) => x.student_id === Number(sid)); return { student_id: r.student_id, marks: r.absent || r.marks === '' || r.marks === null ? null : Number(r.marks), absent: !!r.absent, remarks: r.remarks || null }; });
    const ok = await run(() => api(`/assessments/${id}/scores`, { method: 'PUT', body: { scores } }), 'Marks saved');
    if (ok) { setEdits({}); reload(); }
  };
  const doPaste = () => {
    const next = {}; let n = 0;
    for (const line of paste.split('\n')) {
      const [roll, val] = line.split(/[,\t]/).map((x) => x?.trim());
      const s = rows.find((r) => r.roll_no?.toLowerCase() === roll?.toLowerCase());
      if (!s || val === undefined || val === '') continue;
      next[s.student_id] = /^(a|ab|absent)$/i.test(val) ? { absent: true, marks: null } : { marks: Number(val), absent: false };
      n++;
    }
    setEdits((e) => ({ ...e, ...next })); setShowPaste(false); setPaste(''); toast(`${n} row(s) filled in. Review them, then press Save.`);
  };
  const act = (path, msg, body) => run(() => api(`/assessments/${id}/${path}`, { method: 'POST', body }), msg).then((ok) => ok && reload());
  const publish = async () => { try { await api(`/assessments/${id}/publish`, { method: 'POST', body: {} }); toast('Results published. Students have been notified.'); reload(); } catch (e) { if (/no marks yet/.test(e.message) && window.confirm(`${e.message}\n\nPublish anyway? Students without marks will not see a result.`)) act('publish', 'Results published', { allow_incomplete: true }); else toast(e.message, 'bad'); } };

  return (
    <>
      <button className="btn-ghost mb-3" onClick={onBack}><ArrowLeft className="h-4 w-4" aria-hidden /> All assessments</button>
      <PageHeader title={`${a.subject}: ${a.title}`} subtitle={`${a.department_name}, year ${a.year}${a.semester ? `, semester ${a.semester}` : ''} · out of ${a.max_marks}, pass ${a.pass_marks}`}
        actions={<><a className="btn-secondary" href={`/api/assessments/${id}/export.csv`}><Download className="h-4 w-4" aria-hidden /> CSV</a>
          {can_edit && (published ? <button className="btn-secondary" onClick={() => act('unpublish', 'Results hidden from students')}>Unpublish</button> : <button className="btn-accent" onClick={publish}>Publish results</button>)}</>} />
      <div className="mb-4 flex flex-wrap items-center gap-3"><Badge status={published ? 'approved' : 'draft'} label={published ? 'Published' : 'Draft: students cannot see this yet'} />
        <span className="text-sm text-ink-soft">{stats.entered} of {stats.total} entered · average {stats.average ?? '–'} · highest {stats.highest ?? '–'} · lowest {stats.lowest ?? '–'} · passed {stats.passed}/{stats.appeared}</span></div>
      {editable && <div className="mb-3 flex flex-wrap gap-2"><button className="btn-secondary btn-sm" onClick={() => setShowPaste((s) => !s)}>Paste from spreadsheet</button><button className="btn-primary btn-sm" disabled={!dirty || busy} onClick={save}>Save marks{dirty ? ` (${Object.keys(edits).length} changed)` : ''}</button></div>}
      {showPaste && <div className="card mb-3 space-y-2"><Textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'One student per line: roll number, marks (or A for absent)\nCS24001, 42\nCS24002, A'} className="font-mono" /><button className="btn-primary btn-sm" onClick={doPaste}>Fill in marks</button></div>}
      {!rows.length ? <div className="card"><Empty title="No students in this class" hint="Students need the matching department and year on their account." /></div> : (
        <DataTable rowKey="student_id" rows={rows} columns={[
          { key: 'roll_no', label: 'Roll no', render: (r) => <span className="font-mono">{r.roll_no}</span> }, { key: 'name', label: 'Student' },
          { key: 'marks', label: `Marks (max ${a.max_marks})`, render: (r) => editable ? <input aria-label={`Marks for ${r.name}`} type="number" min="0" max={a.max_marks} step="0.5" disabled={r.absent} className={`input !min-h-[40px] w-28 ${bad(r) ? 'input-error' : ''}`} value={r.marks ?? ''} onChange={(e) => set(r.student_id, { marks: e.target.value === '' ? null : e.target.value })} /> : r.absent ? '–' : r.marks ?? '–' },
          { key: 'absent', label: 'Absent', render: (r) => editable ? <input aria-label={`${r.name} absent`} type="checkbox" className="h-5 w-5" checked={r.absent} onChange={(e) => set(r.student_id, { absent: e.target.checked, marks: null })} /> : r.absent ? 'Yes' : '' },
          { key: 'res', label: 'Result', render: (r) => (r.absent ? <Badge status="cancelled" label="Absent" /> : r.marks === null || r.marks === '' ? '–' : Number(r.marks) >= a.pass_marks ? <Badge status="approved" label="Pass" /> : <Badge status="rejected" label="Fail" />) },
        ]} />
      )}
    </>
  );
}

function StaffResults() {
  const { user } = useAuth();
  const toast = useToast();
  const canCreate = ['faculty', 'hod'].includes(user.role);
  const [open, setOpen] = useState(null);
  const [modal, setModal] = useState(false);
  const { data, error, loading, reload } = useLoad(() => api('/assessments'), []);
  if (open) return <Entry id={open} onBack={() => { setOpen(null); reload(); }} />;
  const remove = async (a) => { if (!window.confirm(`Delete "${a.title}"? Entered marks will be lost.`)) return; try { await api(`/assessments/${a.id}`, { method: 'DELETE' }); toast('Deleted'); reload(); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <PageHeader title="Results" subtitle="Enter marks, then publish them when you are ready. Students only see published results." actions={canCreate && <button className="btn-primary" onClick={() => setModal(true)}><Plus className="h-4 w-4" aria-hidden /> New assessment</button>} />
      <ErrorBanner error={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : <DataTable rows={data?.assessments} empty={<div className="card"><Empty title="No assessments yet" hint={canCreate ? 'Create one for a test, assignment or exam.' : ''} /></div>} columns={[
        { key: 'title', label: 'Assessment', render: (a) => <><button className="font-medium text-secondary hover:underline" onClick={() => setOpen(a.id)}>{a.subject}: {a.title}</button><div className="text-xs text-ink-soft">{a.department_name}, year {a.year} · by {a.created_by_name}</div></> },
        { key: 'entered', label: 'Marks entered', render: (a) => `${a.entered} / ${a.class_size}` },
        { key: 'status', label: 'Status', render: (a) => <Badge status={a.status === 'published' ? 'approved' : 'draft'} label={a.status === 'published' ? 'Published' : 'Draft'} /> },
        { key: 'act', label: 'Action', hideLabel: true, render: (a) => <div className="flex gap-2"><button className="btn-secondary btn-sm" onClick={() => setOpen(a.id)}>{a.status === 'published' ? 'View' : 'Enter marks'}</button>{canCreate && a.status === 'draft' && (a.created_by === user.id || user.role === 'hod') && <button className="btn-ghost btn-sm text-bad" aria-label={`Delete ${a.title}`} onClick={() => remove(a)}><Trash2 className="h-4 w-4" /></button>}</div> },
      ]} />}
      {modal && <CreateModal onClose={() => setModal(false)} onDone={(id) => { reload(); setOpen(id); }} />}
    </>
  );
}

export default function Results() {
  const { user } = useAuth();
  return user.role === 'student' ? <StudentResults /> : <StaffResults />;
}
