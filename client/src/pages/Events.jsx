import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Download, MapPin, Plus, QrCode, ScanLine, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { useLoad, useTab } from '../lib/hooks.js';
import { fmtDateTime, localInput, toIso } from '../lib/format.js';
import QrScanner from '../components/QrScanner.jsx';
import { Badge, DataTable, DecisionModal, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Tabs, Textarea, useAction, useToast } from '../components/ui.jsx';

const CREATORS = ['event_coordinator', 'faculty', 'hod', 'campus_admin'];
const APPROVERS = ['campus_admin', 'hod'];

export function EventForm({ event, onClose, onDone }) {
  const rooms = useLoad(() => api('/rooms'), []);
  const { busy, run } = useAction();
  const [errors, setErrors] = useState({});
  const toLocal = (iso) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const [f, setF] = useState(event ? { title: event.title, description: event.description, category: event.category, room_id: event.room_id || '', start: toLocal(event.start_at), end: toLocal(event.end_at), capacity: event.capacity, is_team: event.is_team, team_min: event.team_min, team_max: event.team_max }
    : { title: '', description: '', category: 'general', room_id: '', start: localInput(72), end: localInput(75), capacity: 100, is_team: false, team_min: 2, team_max: 4 });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const body = { title: f.title, description: f.description, category: f.category, room_id: f.room_id ? Number(f.room_id) : null, start_at: toIso(f.start), end_at: toIso(f.end), capacity: Number(f.capacity), is_team: f.is_team, team_min: Number(f.team_min), team_max: Number(f.team_max) };
    const ok = await run(async () => { try { await api(event ? `/events/${event.id}` : '/events', { method: event ? 'PATCH' : 'POST', body }); } catch (err) { setErrors(err.fields || {}); throw err; } }, event ? 'Event updated' : 'Draft saved. Submit it for approval when ready.');
    if (ok) { onDone(); onClose(); }
  };
  return (
    <Modal title={event ? 'Edit event' : 'Create an event'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Event title" error={errors.title}><Input value={f.title} maxLength={120} onChange={set('title')} /></Field>
        <Field label="Description" error={errors.description}><Textarea rows={4} value={f.description} maxLength={2000} onChange={set('description')} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Category"><Select value={f.category} onChange={set('category')}>{['general', 'technical', 'cultural', 'sports', 'workshop', 'seminar'].map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</Select></Field>
          <Field label="Venue" error={errors.room_id} hint="Booked automatically when approved"><Select value={f.room_id} onChange={set('room_id')}><option value="">No venue yet</option>{(rooms.data?.rooms || []).filter((r) => r.bookable).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.capacity})</option>)}</Select></Field>
          <Field label="Seats" error={errors.capacity}><Input type="number" min="1" value={f.capacity} onChange={set('capacity')} /></Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Starts" error={errors.start_at}><Input type="datetime-local" value={f.start} onChange={set('start')} /></Field>
          <Field label="Ends" error={errors.end_at}><Input type="datetime-local" min={f.start} value={f.end} onChange={set('end')} /></Field>
        </div>
        <label className="flex min-h-[44px] items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.is_team} onChange={set('is_team')} /> Team event (students register as a team)</label>
        {f.is_team && <div className="grid grid-cols-2 gap-3"><Field label="Min team size"><Input type="number" min="2" value={f.team_min} onChange={set('team_min')} /></Field><Field label="Max team size" error={errors.team_max}><Input type="number" min="2" value={f.team_max} onChange={set('team_max')} /></Field></div>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Save draft</Submit></div>
      </form>
    </Modal>
  );
}

function EventCard({ e }) {
  const full = e.registered_count >= e.capacity;
  return (
    <Link to={`/events/${e.id}`} className="card flex flex-col gap-2 transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-2"><h3 className="font-semibold text-primary">{e.title}</h3>{e.is_team && <Badge tone="info" label="Team" />}</div>
      <p className="line-clamp-2 text-sm text-ink-soft">{e.description}</p>
      <div className="mt-auto space-y-1 pt-2 text-sm">
        <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-ink-soft" aria-hidden /> {fmtDateTime(e.start_at)}</div>
        {e.room_name && <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-ink-soft" aria-hidden /> {e.room_name}</div>}
        <div className="flex items-center gap-2"><Users className="h-4 w-4 text-ink-soft" aria-hidden /> {e.registered_count}/{e.capacity} registered {full && <Badge tone="bad" label="Full" />}</div>
      </div>
    </Link>
  );
}

function Registrations() {
  const toast = useToast();
  const { data, error, loading, reload } = useLoad(() => api('/events/my/registrations'), []);
  const [qr, setQr] = useState(null);
  const [fb, setFb] = useState(null);
  const showQr = async (r) => { try { const q = await api(`/events/registrations/${r.registration_id}/qr`); setQr({ ...r, dataUrl: q.dataUrl, code: q.code }); } catch (e) { toast(e.message, 'bad'); } };
  return (
    <>
      <ErrorBanner error={error} onRetry={reload} />
      {loading ? <Spinner /> : <DataTable rowKey="registration_id" rows={data?.registrations} empty={<div className="card"><Empty title="You have not registered for any events" hint="Browse events and join one." /></div>} columns={[
        { key: 'title', label: 'Event', render: (r) => <><Link className="font-medium text-secondary hover:underline" to={`/events/${r.event_id}`}>{r.title}</Link>{r.team_name && <div className="text-xs text-ink-soft">Team: {r.team_name}</div>}</> },
        { key: 'when', label: 'When', render: (r) => fmtDateTime(r.start_at) },
        { key: 'st', label: 'Status', render: (r) => <Badge status={r.event_status === 'cancelled' ? 'cancelled' : r.attended_at ? 'attended' : 'registered'} label={r.event_status === 'cancelled' ? 'Event cancelled' : r.attended_at ? 'Attended' : 'Registered'} /> },
        { key: 'act', label: 'Action', hideLabel: true, render: (r) => (
          <div className="flex flex-wrap gap-2">
            {!r.attended_at && r.event_status === 'approved' && <button className="btn-primary btn-sm" onClick={() => showQr(r)}><QrCode className="h-4 w-4" aria-hidden /> Entry QR</button>}
            {r.attended_at && !r.feedback_given && <button className="btn-secondary btn-sm" onClick={() => setFb(r)}>Give feedback</button>}
            {r.certificate_ready && <a className="btn-accent btn-sm" href={`/api/events/${r.event_id}/certificate`}><Download className="h-4 w-4" aria-hidden /> Certificate</a>}
          </div>) },
      ]} />}
      {qr && <Modal title={qr.title} onClose={() => setQr(null)}><div className="text-center"><img src={qr.dataUrl} alt="Entry QR code" className="mx-auto h-56 w-56" /><p className="mt-1 break-all font-mono text-xs text-ink-soft select-all">Code: {qr.code}</p><p className="mt-2 text-sm text-ink-soft">Show this at the event entrance. {qr.team_name ? `Each team member has their own QR.` : ''}</p></div></Modal>}
      {fb && <FeedbackModal event={{ id: fb.event_id, title: fb.title }} onClose={() => setFb(null)} onDone={reload} />}
    </>
  );
}

export function FeedbackModal({ event, onClose, onDone }) {
  const { busy, run } = useAction();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [err, setErr] = useState('');
  return (
    <Modal title={`Feedback: ${event.title}`} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (!rating) return setErr('Choose a rating from 1 to 5'); const ok = await run(() => api(`/events/${event.id}/feedback`, { method: 'POST', body: { rating, comment } }), 'Thanks for your feedback'); if (ok) { onDone(); onClose(); } }}>
        <fieldset><legend className="label">How was it?</legend>
          <div className="flex gap-2">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" aria-pressed={rating === n} aria-label={`${n} out of 5`} onClick={() => { setRating(n); setErr(''); }} className={`grid h-12 w-12 place-items-center rounded border text-lg font-semibold ${rating >= n ? 'border-accent bg-accent text-white' : 'border-line bg-white text-ink-soft'}`}>{n}</button>)}</div>
          {err && <p className="mt-1 text-xs font-medium text-bad">{err}</p>}
        </fieldset>
        <Field label="Comments (optional)"><Textarea value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Send feedback</Submit></div>
      </form>
    </Modal>
  );
}

function AttendanceScan() {
  const [last, setLast] = useState(null);
  const [error, setError] = useState(null);
  const onCode = async (token) => {
    setError(null);
    try { setLast(await api('/events/attendance/scan', { method: 'POST', body: { token } })); } catch (e) { setLast(null); setError(e); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card"><QrScanner onCode={onCode} placeholder="Paste or type the entry code" /></div>
      <div>
        <ErrorBanner error={error} />
        {last && <div className={`card ${last.already ? 'bg-warn-soft' : 'bg-ok-soft'}`} role="status"><div className="text-lg font-semibold">{last.name}</div><div className="font-mono text-sm">{last.roll_no}</div>{last.team_name && <div className="text-sm">Team {last.team_name}</div>}<div className="mt-2 text-sm">{last.already ? 'Already checked in earlier.' : `Checked in to ${last.event}.`}</div></div>}
        {!last && !error && <div className="card"><Empty title="Waiting for a scan" hint="Scan a participant's entry QR to mark them present." icon={ScanLine} /></div>}
      </div>
    </div>
  );
}

export default function Events() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user.role === 'student';
  const canCreate = CREATORS.includes(user.role);
  const canApprove = APPROVERS.includes(user.role);
  const tabs = ['browse', ...(isStudent ? ['registrations'] : []), ...(canCreate ? ['mine', 'attendance'] : []), ...(canApprove ? ['approvals'] : [])];
  const [tab, setTab] = useTab(tabs, 'browse');
  const [form, setForm] = useState(null);
  const [decision, setDecision] = useState(null);
  const scope = { browse: 'browse', mine: 'mine', approvals: 'approvals' }[tab];
  const list = useLoad(() => (scope ? api(`/events?scope=${scope}`) : Promise.resolve({ events: [] })), [scope]);
  const pending = tab === 'approvals' ? list.data?.events.filter((e) => e.status === 'pending').length : 0;
  const act = async (e, path, msg) => { try { await api(`/events/${e.id}/${path}`, { method: 'POST' }); toast(msg); list.reload(); } catch (err) { toast(err.message, 'bad'); } };

  const cols = [
    { key: 'title', label: 'Event', render: (e) => <><Link className="font-medium text-secondary hover:underline" to={`/events/${e.id}`}>{e.title}</Link><div className="text-xs text-ink-soft">{e.organizer_name}{e.department_name ? ` · ${e.department_name}` : ''}</div></> },
    { key: 'when', label: 'When', render: (e) => <>{fmtDateTime(e.start_at)}<div className="text-xs text-ink-soft">{e.room_name || 'Venue not set'}</div></> },
    { key: 'reg', label: 'Registered', render: (e) => `${e.registered_count}/${e.capacity}` },
    { key: 'status', label: 'Status', render: (e) => <><Badge status={e.status} />{e.decision_note && <div className="mt-1 text-xs text-ink-soft">{e.decision_note}</div>}</> },
    { key: 'act', label: 'Action', hideLabel: true, render: (e) => (
      <div className="flex flex-wrap gap-2">
        {tab === 'mine' && ['draft', 'rejected'].includes(e.status) && <><button className="btn-secondary btn-sm" onClick={() => setForm(e)}>Edit</button><button className="btn-primary btn-sm" onClick={() => act(e, 'submit', e.status === 'draft' ? 'Submitted' : 'Resubmitted')}>Submit for approval</button></>}
        {tab === 'mine' && ['pending', 'approved'].includes(e.status) && <button className="btn-secondary btn-sm" onClick={() => window.confirm('Cancel this event? Registered students will be notified.') && act(e, 'cancel', 'Event cancelled')}>Cancel event</button>}
        {tab === 'approvals' && e.status === 'pending' && <><button className="btn-accent btn-sm" onClick={() => setDecision({ e, d: 'approved' })}>Approve</button><button className="btn-secondary btn-sm" onClick={() => setDecision({ e, d: 'rejected' })}>Reject</button></>}
      </div>) },
  ];

  return (
    <>
      <PageHeader title="Events" subtitle={isStudent ? 'Find events, register alone or as a team, and collect certificates.' : 'Create events, get them approved and manage participants.'} actions={canCreate && <button className="btn-primary" onClick={() => setForm({})}><Plus className="h-4 w-4" aria-hidden /> Create event</button>} />
      <Tabs value={tab} onChange={setTab} tabs={tabs.map((k) => ({ key: k, label: { browse: 'Upcoming events', registrations: 'My registrations', mine: 'My events', attendance: 'Scan attendance', approvals: 'Approvals' }[k], count: k === 'approvals' ? pending : 0 }))} />
      {tab === 'registrations' && <Registrations />}
      {tab === 'attendance' && <AttendanceScan />}
      {tab === 'browse' && (<><ErrorBanner error={list.error} onRetry={list.reload} />{list.loading && !list.data ? <Spinner /> : !list.data?.events.length ? <div className="card"><Empty title="No events right now" hint="Approved events will show up here." /></div> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.data.events.map((e) => <EventCard key={e.id} e={e} />)}</div>}</>)}
      {['mine', 'approvals'].includes(tab) && (<><ErrorBanner error={list.error} onRetry={list.reload} />{list.loading && !list.data ? <Spinner /> : <DataTable columns={cols} rows={list.data?.events} empty={<div className="card"><Empty title={tab === 'mine' ? 'You have not created any events' : 'No events to review'} /></div>} />}</>)}
      {form && <EventForm event={form.id ? form : null} onClose={() => setForm(null)} onDone={() => { list.reload(); if (tab !== 'mine' && canCreate) setTab('mine'); }} />}
      {decision && <DecisionModal title={`${decision.d === 'approved' ? 'Approve' : 'Reject'} "${decision.e.title}"`} decision={decision.d} onClose={() => setDecision(null)}
        onSubmit={async (note) => { await api(`/events/${decision.e.id}/decision`, { method: 'PATCH', body: { decision: decision.d, note } }); toast(`Event ${decision.d}`); list.reload(); }} />}
    </>
  );
}
