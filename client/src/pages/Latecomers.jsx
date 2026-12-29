import { useEffect, useState } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad, useTab } from '../lib/hooks.js';
import { fmtDate, nowTimeStr, todayStr, SHIFT_SHORT } from '../lib/format.js';
import { Badge, DataTable, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Tabs, Textarea, useAction, useToast } from '../components/ui.jsx';

const RECORDERS = ['security', 'campus_admin'];

function StudentPicker({ value, onPick, error }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  useEffect(() => {
    if (value || q.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(() => api(`/users/students${qs({ q })}`).then((r) => setResults(r.students)).catch(() => setResults([])), 250);
    return () => clearTimeout(t);
  }, [q, value]);
  if (value) return (
    <div className="flex items-center justify-between rounded border border-line bg-primary-soft px-3 py-2 text-sm">
      <span><b>{value.name}</b> <span className="font-mono text-xs text-ink-soft">{value.roll_no}</span> · {value.department_name}{value.shift ? ` · ${SHIFT_SHORT[value.shift] || value.shift}` : ''}</span>
      <button type="button" className="font-medium text-secondary" onClick={() => onPick(null)}>Change</button>
    </div>
  );
  return (
    <div className="relative">
      <Field label="Student" error={error} hint="Type at least 2 letters of a name or roll number">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search students" autoComplete="off" />
      </Field>
      {results.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded border border-line bg-white shadow-lg">
          {results.map((s) => <li key={s.id}><button type="button" className="flex min-h-[44px] w-full items-center justify-between px-3 text-left text-sm hover:bg-muted" onClick={() => { onPick(s); setQ(''); }}><span>{s.name}</span><span className="font-mono text-xs text-ink-soft">{s.roll_no} · {s.department_name}</span></button></li>)}
        </ul>
      )}
    </div>
  );
}

function RecordModal({ onClose, onDone }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [student, setStudent] = useState(null);
  const [f, setF] = useState({ late_date: todayStr(), late_time: nowTimeStr(), gate_name: 'Main Gate', reason: '', id_card_collected: true });
  const [errors, setErrors] = useState({});
  const submit = async (e) => {
    e.preventDefault();
    setErrors({});
    if (!student) return setErrors({ student_id: 'Choose a student' });
    try {
      const r = await run(async () => {
        try { return await api('/latecomers', { method: 'POST', body: { ...f, student_id: student.id } }); } catch (err) { setErrors(err.fields || {}); throw err; }
      });
      if (r) { toast(r.repeat ? `Recorded. This is late arrival number ${r.late_count}: the HOD was notified.` : 'Late arrival recorded'); onDone(); onClose(); }
    } catch { /* shown by run */ }
  };
  return (
    <Modal title="Record a late arrival" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <StudentPicker value={student} onPick={setStudent} error={errors.student_id} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" error={errors.late_date}><Input type="date" max={todayStr()} value={f.late_date} onChange={(e) => setF({ ...f, late_date: e.target.value })} /></Field>
          <Field label="Time" error={errors.late_time}><Input type="time" value={f.late_time} onChange={(e) => setF({ ...f, late_time: e.target.value })} /></Field>
        </div>
        <Field label="Gate"><Select value={f.gate_name} onChange={(e) => setF({ ...f, gate_name: e.target.value })}><option value="Main Gate">Main Gate (GST Road)</option><option value="Hostel Gate">Hostel Gate</option><option value="Rear Gate">Rear Gate</option></Select></Field>
        <Field label="Reason (optional)"><Textarea value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <label className="flex min-h-[44px] items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.id_card_collected} onChange={(e) => setF({ ...f, id_card_collected: e.target.checked })} /> ID card collected from the student</label>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Save record</Submit></div>
      </form>
    </Modal>
  );
}

export default function Latecomers() {
  const { user, settings } = useAuth();
  const canRecord = RECORDERS.includes(user.role);
  const isStudent = user.role === 'student';
  const [tab, setTab] = useTab(['records', 'repeat'], 'records');
  const [filters, setFilters] = useState({ from: '', to: '', q: '', id_card: '' });
  const [modal, setModal] = useState(false);
  const { busy, run } = useAction();
  const records = useLoad(() => api(`/latecomers${qs(filters)}`), [filters.from, filters.to, filters.q, filters.id_card]);
  const repeat = useLoad(() => (isStudent ? Promise.resolve({ students: [] }) : api('/latecomers/repeat')), []);

  const setCard = (r, status) => run(async () => { await api(`/latecomers/${r.id}/id-card`, { method: 'PATCH', body: { status } }); records.reload(); repeat.reload(); }, status === 'returned' ? 'ID card marked as returned' : 'ID card marked as collected');

  const cols = [
    { key: 'late_date', label: 'Date', render: (r) => fmtDate(r.late_date) },
    { key: 'late_time', label: 'Time' },
    ...(!isStudent ? [{ key: 'student_name', label: 'Student', render: (r) => <><div className="font-medium">{r.student_name}</div><div className="font-mono text-xs text-ink-soft">{r.roll_no}</div></> }, { key: 'department_name', label: 'Department' }] : []),
    { key: 'reason', label: 'Reason' },
    { key: 'id_card_status', label: 'ID card', render: (r) => <Badge status={r.id_card_status} label={{ not_collected: 'Not collected', collected: 'Held by security', returned: 'Returned' }[r.id_card_status]} /> },
    ...(canRecord ? [{ key: 'act', label: 'Action', hideLabel: true, render: (r) => r.id_card_status === 'collected' ? <button className="btn-secondary btn-sm" disabled={busy} onClick={() => setCard(r, 'returned')}>Mark returned</button> : r.id_card_status === 'not_collected' ? <button className="btn-secondary btn-sm" disabled={busy} onClick={() => setCard(r, 'collected')}>Mark collected</button> : null }] : []),
  ];

  return (
    <>
      <PageHeader title="Latecomers" subtitle={isStudent ? 'Your late arrivals and ID card status' : `Students with ${settings?.lateThreshold || 3} or more late arrivals in ${settings?.lateWindowDays || 30} days are flagged as repeat latecomers.`}
        actions={<>
          {!isStudent && <a className="btn-secondary" href={`/api/latecomers/report.csv${qs(filters)}`}><Download className="h-4 w-4" aria-hidden /> Download report</a>}
          {canRecord && <button className="btn-primary" onClick={() => setModal(true)}><Plus className="h-4 w-4" aria-hidden /> Record late arrival</button>}
        </>} />
      {!isStudent && <Tabs value={tab} onChange={setTab} tabs={[{ key: 'records', label: 'All records' }, { key: 'repeat', label: 'Repeat latecomers', count: repeat.data?.students?.length }]} />}
      {tab === 'records' && (
        <>
          {!isStudent && (
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <Field label="Search"><div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-soft" aria-hidden /><Input className="pl-9" placeholder="Name or roll no" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} /></div></Field>
              <Field label="From"><Input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></Field>
              <Field label="To"><Input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></Field>
              <Field label="ID card"><Select value={filters.id_card} onChange={(e) => setFilters({ ...filters, id_card: e.target.value })}><option value="">Any</option><option value="not_collected">Not collected</option><option value="collected">Held by security</option><option value="returned">Returned</option></Select></Field>
            </div>
          )}
          <ErrorBanner error={records.error} onRetry={records.reload} />
          {records.loading && !records.data ? <Spinner /> : <DataTable columns={cols} rows={records.data?.records} empty={<Empty title="No late arrivals found" hint={canRecord ? 'Use "Record late arrival" when a student comes in late.' : 'Nothing matches these filters.'} />} />}
        </>
      )}
      {tab === 'repeat' && (
        <>
          <ErrorBanner error={repeat.error} onRetry={repeat.reload} />
          {repeat.loading ? <Spinner /> : <DataTable rowKey="student_id" rows={repeat.data?.students} empty={<Empty title="No repeat latecomers" hint="Great: nobody has reached the limit in this period." />} columns={[
            { key: 'student_name', label: 'Student', render: (r) => <><div className="font-medium">{r.student_name}</div><div className="font-mono text-xs text-ink-soft">{r.roll_no}</div></> },
            { key: 'department_name', label: 'Department' },
            { key: 'late_count', label: 'Late arrivals', render: (r) => <Badge tone="bad" label={`${r.late_count} times`} /> },
            { key: 'last_late', label: 'Most recent', render: (r) => fmtDate(r.last_late) },
            { key: 'cards_pending', label: 'ID cards held' },
          ]} />}
        </>
      )}
      {modal && <RecordModal onClose={() => setModal(false)} onDone={() => { records.reload(); repeat.reload(); }} />}
    </>
  );
}
