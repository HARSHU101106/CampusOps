import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { SHIFT_LABEL, SHIFT_SHORT } from '../lib/format.js';
import { ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, useAction, useToast } from '../components/ui.jsx';

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function SlotForm({ slot, dept, shift, year, depts, onClose, onDone }) {
  const { user } = useAuth();
  const rooms = useLoad(() => api('/rooms'), []);
  const staff = useLoad(() => api(`/users${qs({ department_id: dept })}`).catch(() => ({ users: [] })), [dept]);
  const { busy, run } = useAction();
  const [f, setF] = useState(slot ? { weekday: slot.weekday, start_time: slot.start_time, end_time: slot.end_time, subject: slot.subject, faculty_id: slot.faculty_id || '', room_id: slot.room_id || '' } : { weekday: 1, start_time: shift === 'shift_2' ? '13:00' : '08:20', end_time: shift === 'shift_2' ? '13:50' : '09:10', subject: '', faculty_id: '', room_id: '' });
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const teachers = (staff.data?.users || []).filter((u) => ['faculty', 'hod'].includes(u.role));
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const body = { department_id: dept, shift: shift || 'shift_1', year, weekday: Number(f.weekday), start_time: f.start_time, end_time: f.end_time, subject: f.subject, faculty_id: f.faculty_id ? Number(f.faculty_id) : null, room_id: f.room_id ? Number(f.room_id) : null };
    const ok = await run(async () => { try { await api(slot ? `/timetable/${slot.id}` : '/timetable', { method: slot ? 'PATCH' : 'POST', body }); } catch (err) { setErrors(err.fields || {}); throw err; } }, slot ? 'Period updated' : 'Period added');
    if (ok) { onDone(); onClose(); }
  };
  return (
    <Modal title={slot ? 'Edit period' : 'Add a period'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Subject" error={errors.subject}><Input value={f.subject} onChange={set('subject')} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Day" error={errors.weekday}><Select value={f.weekday} onChange={set('weekday')}>{DAYS.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</Select></Field>
          <Field label="From" error={errors.start_time}><Input type="time" value={f.start_time} onChange={set('start_time')} /></Field>
          <Field label="To" error={errors.end_time}><Input type="time" value={f.end_time} onChange={set('end_time')} /></Field>
        </div>
        <Field label="Teacher" error={errors.faculty_id}><Select value={f.faculty_id} onChange={set('faculty_id')}><option value="">Not set</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>
        <Field label="Room" error={errors.room_id}><Select value={f.room_id} onChange={set('room_id')}><option value="">Not set</option>{(rooms.data?.rooms || []).map((r) => <option key={r.id} value={r.id}>{r.room_no} — {r.name} ({r.block || 'Campus'})</option>)}</Select></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>{slot ? 'Save' : 'Add period'}</Submit></div>
      </form>
    </Modal>
  );
}

export default function Timetable() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user.role === 'student';
  const canManage = ['hod', 'campus_admin', 'super_admin'].includes(user.role);
  const fixedDept = ['hod', 'faculty'].includes(user.role);
  const depts = useLoad(() => api('/departments'), []);
  const [view, setView] = useState(isStudent ? 'class' : user.role === 'faculty' ? 'mine' : 'class');
  const [dept, setDept] = useState(fixedDept || isStudent ? user.department_id : '');
  const [shift, setShift] = useState(['aided', 'shift_1', 'shift_2'].includes(user.shift) ? user.shift : 'shift_1');
  const [year, setYear] = useState(isStudent ? user.year : 3);
  const [form, setForm] = useState(null);
  const params = view === 'mine' ? { mine: 'true' } : isStudent ? {} : { department_id: dept, shift, year };
  const ready = view === 'mine' || isStudent || dept;
  const { data, error, loading, reload } = useLoad(() => (ready ? api(`/timetable${qs(params)}`) : Promise.resolve({ slots: [] })), [view, dept, shift, year]);
  const slots = data?.slots || [];
  const times = [...new Set(slots.map((s) => `${s.start_time}-${s.end_time}`))].sort();
  const cell = (day, t) => slots.filter((s) => s.weekday === day && `${s.start_time}-${s.end_time}` === t);
  const remove = async (s) => { if (!window.confirm(`Remove ${s.subject} on ${DAYS[s.weekday]}?`)) return; try { await api(`/timetable/${s.id}`, { method: 'DELETE' }); toast('Period removed'); reload(); } catch (e) { toast(e.message, 'bad'); } };
  const today = new Date().getDay();

  return (
    <>
      <PageHeader title="Timetable" subtitle={isStudent ? 'Your weekly class timetable' : view === 'mine' ? 'Your teaching timetable' : 'Weekly class timetable'}
        actions={canManage && ready && view === 'class' && <button className="btn-primary" onClick={() => setForm({})}><Plus className="h-4 w-4" aria-hidden /> Add period</button>} />
      {!isStudent && (
        <div className="card mb-4 flex flex-wrap items-end gap-3">
          {['faculty', 'hod'].includes(user.role) && <div className="w-48"><Field label="Show"><Select value={view} onChange={(e) => setView(e.target.value)}><option value="class">A class</option><option value="mine">My teaching</option></Select></Field></div>}
          {view === 'class' && <>
            {!fixedDept && <div className="w-56"><Field label="Department"><Select value={dept} onChange={(e) => setDept(Number(e.target.value))}><option value="">Choose</option>{(depts.data?.departments || []).filter((d) => d.kind === 'academic').map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field></div>}
            <div className="w-52"><Field label="Shift"><Select value={shift} onChange={(e) => setShift(e.target.value)}>{["aided", "shift_1", "shift_2"].map((sh) => <option key={sh} value={sh}>{SHIFT_LABEL[sh]}</option>)}</Select></Field></div>
            <div className="w-32"><Field label="Year"><Select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}</Select></Field></div>
          </>}
        </div>
      )}
      <ErrorBanner error={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : !ready ? <div className="card text-center text-sm text-ink-soft">Choose a department to see its timetable.</div> : !slots.length ? <div className="card text-center text-sm text-ink-soft">No periods have been added yet.{canManage && ' Use "Add period" to start.'}</div> : (
        <>
          <div className="hidden overflow-x-auto rounded border border-line bg-white md:block">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-muted"><tr><th className="th">Time</th>{DAYS.slice(1, 7).map((d, i) => <th key={d} className={`th ${today === i + 1 ? 'text-accent-dark' : ''}`}>{d}{today === i + 1 && ' (today)'}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {times.map((t) => (
                  <tr key={t}><td className="td whitespace-nowrap font-mono text-xs">{t.replace('-', ' to ')}</td>
                    {[1, 2, 3, 4, 5, 6].map((d) => <td key={d} className={`td ${today === d ? 'bg-accent-soft/40' : ''}`}>{cell(d, t).map((s) => <SlotCard key={s.id} s={s} view={view} manage={canManage && view === 'class'} onEdit={() => setForm(s)} onDelete={() => remove(s)} />)}</td>)}
                  </tr>))}
              </tbody>
            </table>
          </div>
          <div className="space-y-4 md:hidden">
            {[1, 2, 3, 4, 5, 6].map((d) => { const day = slots.filter((s) => s.weekday === d); return day.length ? (
              <section key={d} className="card"><h2 className={`mb-2 font-semibold ${today === d ? 'text-accent-dark' : 'text-primary'}`}>{DAYS[d]}{today === d && ' (today)'}</h2>
                <ul className="divide-y divide-line">{day.map((s) => <li key={s.id} className="py-2"><div className="font-mono text-xs text-ink-soft">{s.start_time} to {s.end_time}</div><SlotCard s={s} view={view} manage={canManage && view === 'class'} onEdit={() => setForm(s)} onDelete={() => remove(s)} /></li>)}</ul></section>) : null; })}
          </div>
        </>
      )}
      {form && <SlotForm slot={form.id ? form : null} dept={Number(dept)} shift={shift} year={year} onClose={() => setForm(null)} onDone={reload} />}
    </>
  );
}

function SlotCard({ s, view, manage, onEdit, onDelete }) {
  return (
    <div className="mb-1 rounded bg-primary-soft p-2">
      <div className="font-medium text-primary">{s.subject}</div>
      <div className="text-xs text-ink-soft">{view === 'mine' ? `${s.department_name}, year ${s.year}` : s.faculty_name || 'Teacher not set'}{s.room_no ? ` · ${s.room_no}${s.room_block ? ' (' + s.room_block + ')' : ''}` : ''}{s.shift ? ` · ${SHIFT_SHORT[s.shift] || s.shift}` : ''}</div>
      {manage && <div className="mt-1 flex gap-1"><button className="btn-ghost btn-sm !min-h-[32px] !px-2" onClick={onEdit} aria-label={`Edit ${s.subject}`}><Pencil className="h-3.5 w-3.5" /></button><button className="btn-ghost btn-sm !min-h-[32px] !px-2 text-bad" onClick={onDelete} aria-label={`Remove ${s.subject}`}><Trash2 className="h-3.5 w-3.5" /></button></div>}
    </div>
  );
}
