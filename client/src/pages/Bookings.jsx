import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad, useTab } from '../lib/hooks.js';
import { fmtDateTime, fmtTime, localInput, todayStr, toIso } from '../lib/format.js';
import { Badge, DataTable, DecisionModal, Empty, ErrorBanner, Field, Input, PageHeader, Select, Spinner, Submit, Tabs, useAction, useToast } from '../components/ui.jsx';

const REQUESTERS = ['faculty', 'hod', 'event_coordinator', 'campus_admin'];
const APPROVERS = ['campus_admin', 'hod'];

function NewBooking({ onDone }) {
  const [params] = useSearchParams();
  const toast = useToast();
  const { busy, run } = useAction();
  const rooms = useLoad(() => api('/rooms'), []);
  const [f, setF] = useState({ room_id: params.get('room') || '', purpose: '', start: localInput(24), end: localInput(26) });
  const [errors, setErrors] = useState({});
  const [avail, setAvail] = useState(null);

  useEffect(() => {
    setAvail(null);
    if (!f.room_id || !f.start || !f.end || new Date(f.end) <= new Date(f.start)) return;
    const t = setTimeout(() => api(`/bookings/availability${qs({ room_id: f.room_id, start_at: toIso(f.start), end_at: toIso(f.end) })}`).then(setAvail).catch(() => setAvail(null)), 300);
    return () => clearTimeout(t);
  }, [f.room_id, f.start, f.end]);

  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const r = await run(async () => {
      try { return await api('/bookings', { method: 'POST', body: { room_id: Number(f.room_id) || undefined, purpose: f.purpose, start_at: toIso(f.start), end_at: toIso(f.end) } }); }
      catch (err) { setErrors(err.fields || {}); throw err; }
    });
    if (r) { toast(r.status === 'approved' ? 'Booking confirmed' : 'Request sent for approval'); setF({ ...f, purpose: '' }); onDone(); }
  };
  const bookable = (rooms.data?.rooms || []).filter((r) => r.bookable);
  return (
    <form onSubmit={submit} className="card max-w-xl space-y-4" noValidate>
      <Field label="Hall or room" error={errors.room_id}>
        <Select value={f.room_id} onChange={(e) => setF({ ...f, room_id: e.target.value })}>
          <option value="">Choose a room</option>
          {bookable.map((r) => <option key={r.id} value={r.id}>{r.block ? `${r.block} — ` : ''}{r.name} ({r.room_no}) · {r.capacity} seats</option>)}
        </Select>
      </Field>
      <Field label="Purpose" error={errors.purpose}><Input value={f.purpose} maxLength={200} onChange={(e) => setF({ ...f, purpose: e.target.value })} placeholder="e.g. Guest lecture on cloud careers" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Starts" error={errors.start_at}><Input type="datetime-local" min={localInput(0)} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label="Ends" error={errors.end_at}><Input type="datetime-local" min={f.start} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
      </div>
      {avail && (avail.available
        ? <p className="flex items-center gap-2 text-sm text-ok" role="status"><Check className="h-4 w-4" aria-hidden /> This slot is free.</p>
        : <p className="flex items-center gap-2 text-sm text-bad" role="status"><X className="h-4 w-4" aria-hidden /> Already booked {fmtDateTime(avail.clash.start_at)} to {fmtTime(avail.clash.end_at)} ({avail.clash.purpose}).</p>)}
      <Submit busy={busy}>Request booking</Submit>
    </form>
  );
}

function Calendar() {
  const rooms = useLoad(() => api('/rooms'), []);
  const [room, setRoom] = useState('');
  const [date, setDate] = useState(todayStr());
  const cal = useLoad(() => (room ? api(`/bookings/calendar${qs({ room_id: room, date })}`) : Promise.resolve({ bookings: [] })), [room, date]);
  return (
    <>
      <div className="card mb-4 grid gap-3 sm:grid-cols-2">
        <Field label="Room"><Select value={room} onChange={(e) => setRoom(e.target.value)}><option value="">Choose a room</option>{(rooms.data?.rooms || []).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.room_no})</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      {!room ? <div className="card"><Empty title="Choose a room" hint="See everything booked in it for the day." /></div> : cal.loading ? <Spinner /> : (
        <DataTable rows={cal.data?.bookings} empty={<div className="card"><Empty title="No bookings on this day" hint="The room is free all day apart from its regular timetable." /></div>} columns={[
          { key: 'time', label: 'Time', render: (b) => `${fmtTime(b.start_at)} to ${fmtTime(b.end_at)}` }, { key: 'purpose', label: 'Purpose' },
          { key: 'requester_name', label: 'Booked by' }, { key: 'status', label: 'Status', render: (b) => <Badge status={b.status} /> },
        ]} />
      )}
    </>
  );
}

export default function Bookings() {
  const { user } = useAuth();
  const toast = useToast();
  const canRequest = REQUESTERS.includes(user.role);
  const canApprove = APPROVERS.includes(user.role);
  const tabs = [...(canRequest ? ['new', 'mine'] : []), ...(canApprove ? ['approvals'] : []), ...(['campus_admin', 'super_admin', 'security'].includes(user.role) ? ['all'] : []), 'calendar'];
  const [tab, setTab] = useTab(tabs, tabs[0]);
  const [decision, setDecision] = useState(null);
  const scope = { mine: 'mine', approvals: 'approvals', all: 'all' }[tab];
  const list = useLoad(() => (scope ? api(`/bookings${qs({ scope })}`) : Promise.resolve({ bookings: [] })), [scope]);
  const pendingCount = tab === 'approvals' ? list.data?.bookings.filter((b) => b.status === 'pending').length : 0;

  const cancel = async (b) => {
    if (!window.confirm('Cancel this booking?')) return;
    try { await api(`/bookings/${b.id}/cancel`, { method: 'PATCH' }); toast('Booking cancelled'); list.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const cols = [
    { key: 'room', label: 'Room', render: (b) => <><div className="font-medium">{b.room_name}</div><div className="text-xs text-ink-soft">{b.room_no} · {b.capacity} seats</div></> },
    { key: 'purpose', label: 'Purpose' },
    { key: 'when', label: 'When', render: (b) => <>{fmtDateTime(b.start_at)}<div className="text-xs text-ink-soft">to {fmtDateTime(b.end_at)}</div></> },
    ...(tab !== 'mine' ? [{ key: 'requester_name', label: 'Requested by', render: (b) => <>{b.requester_name}<div className="text-xs text-ink-soft">{b.department_name}</div></> }] : []),
    { key: 'status', label: 'Status', render: (b) => <><Badge status={b.status} />{b.decision_note && <div className="mt-1 text-xs text-ink-soft">{b.decision_note}</div>}</> },
    { key: 'act', label: 'Action', hideLabel: true, render: (b) => (
      <div className="flex flex-wrap gap-2">
        {tab === 'approvals' && b.status === 'pending' && <><button className="btn-accent btn-sm" onClick={() => setDecision({ b, d: 'approved' })}>Approve</button><button className="btn-secondary btn-sm" onClick={() => setDecision({ b, d: 'rejected' })}>Reject</button></>}
        {['mine', 'all'].includes(tab) && ['pending', 'approved'].includes(b.status) && new Date(b.start_at) > new Date() && !b.event_id && (b.requester_id === user.id || user.role === 'campus_admin') && <button className="btn-secondary btn-sm" onClick={() => cancel(b)}>Cancel</button>}
      </div>) },
  ];
  return (
    <>
      <PageHeader title="Hall booking" subtitle="Request a hall, check what is already booked, and approve requests." />
      <Tabs value={tab} onChange={setTab} tabs={tabs.map((k) => ({ key: k, label: { new: 'New request', mine: 'My bookings', approvals: 'Approvals', all: 'All bookings', calendar: 'Day view' }[k], count: k === 'approvals' ? pendingCount : 0 }))} />
      {tab === 'new' && <NewBooking onDone={() => setTab('mine')} />}
      {tab === 'calendar' && <Calendar />}
      {scope && (<><ErrorBanner error={list.error} onRetry={list.reload} />{list.loading && !list.data ? <Spinner /> : <DataTable columns={cols} rows={list.data?.bookings} empty={<div className="card"><Empty title={tab === 'approvals' ? 'Nothing waiting for approval' : 'No bookings yet'} /></div>} />}</>)}
      {decision && <DecisionModal title={`${decision.d === 'approved' ? 'Approve' : 'Reject'} ${decision.b.room_name}`} decision={decision.d} onClose={() => setDecision(null)}
        onSubmit={async (note) => { await api(`/bookings/${decision.b.id}/decision`, { method: 'PATCH', body: { decision: decision.d, note } }); toast(`Booking ${decision.d}`); list.reload(); }} />}
    </>
  );
}
