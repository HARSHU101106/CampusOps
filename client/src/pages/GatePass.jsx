import { useEffect, useState } from 'react';
import { MapPin, QrCode } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { locate, useLoad, useTab } from '../lib/hooks.js';
import { fmtDateTime, localInput, titleCase, toIso, SHIFT_SHORT } from '../lib/format.js';
import MapPicker from '../components/MapPicker.jsx';
import { Badge, DataTable, DecisionModal, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Tabs, Textarea, useAction, useToast } from '../components/ui.jsx';

function PassTicket({ pass, onClose }) {
  const qr = useLoad(() => api(`/gatepasses/${pass.id}/qr`), [pass.id]);
  return (
    <Modal title="Gate pass" onClose={onClose}>
      <div className="ticket rounded border border-line p-5 text-center">
        <div className="mb-1 flex justify-center"><Badge status={pass.effective_status} /></div>
        <p className="text-lg font-semibold text-primary">{pass.student_name}</p>
        <p className="font-mono text-sm text-ink-soft">{pass.roll_no} · {pass.department_name}{pass.shift ? ` · ${SHIFT_SHORT[pass.shift] || pass.shift}` : ''}{pass.is_hosteller ? ' · Hosteller' : ' · Day Scholar'}</p>
        <div className="my-4 grid place-items-center">
          {qr.loading ? <Spinner label="Loading QR" /> : qr.error ? <ErrorBanner error={qr.error} /> : <img src={qr.data.dataUrl} alt="Gate pass QR code" className="h-56 w-56" />}
          {qr.data && <p className="mt-1 break-all font-mono text-xs text-ink-soft select-all">Code: {qr.data.code}</p>}
        </div>
        <div className="border-t border-dashed border-line pt-3 text-sm">
          <div><span className="text-ink-soft">Leave:</span> {fmtDateTime(pass.out_at)}</div>
          <div><span className="text-ink-soft">Back by:</span> {fmtDateTime(pass.expected_return_at)}</div>
          <div className="mt-1 text-ink-soft">{titleCase(pass.type)} · {pass.reason}</div>
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-ink-soft">Show this QR to the security guard at the gate, both when leaving and when returning.</p>
    </Modal>
  );
}

function Apply({ onDone }) {
  const { settings } = useAuth();
  const toast = useToast();
  const { busy, run } = useAction();
  const [f, setF] = useState({ type: 'personal', reason: '', out: localInput(0.25), back: localInput(4) });
  const [errors, setErrors] = useState({});
  const [pos, setPos] = useState(null);
  const [gpsError, setGpsError] = useState('');
  const [locating, setLocating] = useState(false);

  const getPos = async () => {
    setLocating(true); setGpsError('');
    try { setPos(await locate()); } catch (e) { setGpsError(e.message); } finally { setLocating(false); }
  };
  useEffect(() => { getPos(); }, []);
  const demoPos = () => settings?.geofence && setPos({ lat: settings.geofence.lat, lng: settings.geofence.lng, accuracy: 0, demo: true });

  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    if (!pos) return setErrors({ location: 'We need your location to confirm you are on campus' });
    const r = await run(async () => {
      try { return await api('/gatepasses', { method: 'POST', body: { type: f.type, reason: f.reason, out_at: toIso(f.out), expected_return_at: toIso(f.back), lat: pos.lat, lng: pos.lng } }); }
      catch (err) { setErrors(err.fields || {}); throw err; }
    });
    if (r) { toast('Request sent to your mentor for approval'); onDone(); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <form onSubmit={submit} className="card space-y-4" noValidate>
        <Field label="Type of pass"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="personal">Personal</option><option value="on_duty">On duty (college work)</option></Select></Field>
        <Field label="Reason" error={errors.reason}><Textarea value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Doctor appointment" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Leaving at" error={errors.out_at}><Input type="datetime-local" value={f.out} min={localInput(-0.1)} onChange={(e) => setF({ ...f, out: e.target.value })} /></Field>
          <Field label="Back by" error={errors.expected_return_at}><Input type="datetime-local" value={f.back} min={f.out} onChange={(e) => setF({ ...f, back: e.target.value })} /></Field>
        </div>
        {errors.location && <p role="alert" className="rounded bg-bad-soft p-3 text-sm text-bad">{errors.location}</p>}
        <Submit busy={busy}>Request gate pass</Submit>
      </form>
      <div className="card space-y-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold text-primary">Your location</h2>
          <button type="button" className="btn-secondary btn-sm" onClick={getPos} disabled={locating}><MapPin className="h-4 w-4" aria-hidden /> {locating ? 'Locating…' : 'Update'}</button></div>
        {settings?.geofence && <MapPicker lat={settings.geofence.lat} lng={settings.geofence.lng} radius={settings.geofence.radius_m} marker={pos} height={240} />}
        <p className="text-sm text-ink-soft" role="status">
          {pos ? `Location found${pos.demo ? ' (demo location)' : pos.accuracy ? `, accurate to about ${Math.round(pos.accuracy)} m` : ''}. The server checks you are inside the green campus area.` : gpsError || 'Finding your location…'}
        </p>
        {settings?.demoMode && <button type="button" className="btn-ghost btn-sm" onClick={demoPos}>Use demo location (inside campus)</button>}
      </div>
    </div>
  );
}

export default function GatePass() {
  const { user } = useAuth();
  const toast = useToast();
  const isStudent = user.role === 'student';
  const tabs = isStudent ? ['mine', 'new'] : ['approvals', 'history'];
  const [tab, setTab] = useTab(tabs, tabs[0]);
  const list = useLoad(() => api('/gatepasses'), []);
  const [view, setView] = useState(null);
  const [decision, setDecision] = useState(null);
  const rows = (list.data?.passes || []).filter((p) => (tab === 'approvals' ? p.status === 'pending' : tab === 'history' ? p.status !== 'pending' : true));
  const pending = (list.data?.passes || []).filter((p) => p.status === 'pending').length;

  const cancel = async (p) => {
    if (!window.confirm('Cancel this gate pass?')) return;
    try { await api(`/gatepasses/${p.id}/cancel`, { method: 'PATCH' }); toast('Gate pass cancelled'); list.reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  const cols = [
    ...(!isStudent ? [{ key: 'student', label: 'Student', render: (p) => <><div className="font-medium">{p.student_name}</div><div className="font-mono text-xs text-ink-soft">{p.roll_no} · {p.department_name}</div></> }] : []),
    { key: 'type', label: 'Type', render: (p) => titleCase(p.type) },
    { key: 'reason', label: 'Reason' },
    { key: 'when', label: 'Leave / back by', render: (p) => <>{fmtDateTime(p.out_at)}<div className="text-xs text-ink-soft">{fmtDateTime(p.expected_return_at)}</div></> },
    { key: 'status', label: 'Status', render: (p) => <><Badge status={p.effective_status} />{p.decision_note && <div className="mt-1 text-xs text-ink-soft">{p.decision_note}</div>}</> },
    { key: 'act', label: 'Action', hideLabel: true, render: (p) => (
      <div className="flex flex-wrap gap-2">
        {isStudent && ['approved', 'exited'].includes(p.status) && p.effective_status !== 'expired' && <button className="btn-primary btn-sm" onClick={() => setView(p)}><QrCode className="h-4 w-4" aria-hidden /> Show QR</button>}
        {isStudent && ['pending', 'approved'].includes(p.status) && <button className="btn-secondary btn-sm" onClick={() => cancel(p)}>Cancel</button>}
        {!isStudent && p.status === 'pending' && <><button className="btn-accent btn-sm" onClick={() => setDecision({ p, d: 'approved' })}>Approve</button><button className="btn-secondary btn-sm" onClick={() => setDecision({ p, d: 'rejected' })}>Reject</button></>}
      </div>) },
  ];
  return (
    <>
      <PageHeader title="Gate pass" subtitle={isStudent ? 'Request permission to leave campus and show your QR at the gate.' : 'Approve gate pass requests from your students.'} />
      <Tabs value={tab} onChange={setTab} tabs={tabs.map((k) => ({ key: k, label: { mine: 'My passes', new: 'New request', approvals: 'Approvals', history: 'History' }[k], count: k === 'approvals' ? pending : 0 }))} />
      {tab === 'new' ? <Apply onDone={() => { list.reload(); setTab('mine'); }} /> : (
        <>
          <ErrorBanner error={list.error} onRetry={list.reload} />
          {list.loading && !list.data ? <Spinner /> : <DataTable columns={cols} rows={rows} empty={<div className="card"><Empty title={tab === 'approvals' ? 'No requests waiting' : 'No gate passes yet'} /></div>} />}
        </>
      )}
      {view && <PassTicket pass={view} onClose={() => setView(null)} />}
      {decision && <DecisionModal title={`${decision.d === 'approved' ? 'Approve' : 'Reject'} pass for ${decision.p.student_name}`} decision={decision.d} onClose={() => setDecision(null)}
        onSubmit={async (note) => { await api(`/gatepasses/${decision.p.id}/decision`, { method: 'PATCH', body: { decision: decision.d, note } }); toast(`Gate pass ${decision.d}`); list.reload(); }} />}
    </>
  );
}
