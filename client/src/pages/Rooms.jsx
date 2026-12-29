import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtTime, titleCase, localInput, toIso, CAMPUS_BLOCKS } from '../lib/format.js';
import { Badge, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, useAction, useToast } from '../components/ui.jsx';

const TYPES = ['classroom', 'lab', 'seminar_hall', 'auditorium', 'library', 'sports', 'hostel'];
const FACILITIES = ['Smart board', 'Projector', 'Wi-Fi', 'AC', 'Sound system', 'Computers'];

function RoomForm({ room, onClose, onDone }) {
  const { busy, run } = useAction();
  const [f, setF] = useState(room ? { ...room } : { room_no: '', name: '', type: 'classroom', block: 'IT Block', floor: 0, capacity: 60, facilities: [], bookable: true });
  const [errors, setErrors] = useState({});
  const toggle = (x) => setF({ ...f, facilities: f.facilities.includes(x) ? f.facilities.filter((y) => y !== x) : [...f.facilities, x] });
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const body = { room_no: f.room_no, name: f.name, type: f.type, block: f.block || 'IT Block', floor: Number(f.floor), capacity: Number(f.capacity), facilities: f.facilities, bookable: f.bookable };
    const ok = await run(async () => { try { await api(room ? `/rooms/${room.id}` : '/rooms', { method: room ? 'PATCH' : 'POST', body }); } catch (err) { setErrors(err.fields || {}); throw err; } }, room ? 'Room updated' : 'Room added');
    if (ok) { onDone(); onClose(); }
  };
  return (
    <Modal title={room ? 'Edit room' : 'Add a room'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Room number" error={errors.room_no}><Input value={f.room_no} onChange={(e) => setF({ ...f, room_no: e.target.value })} /></Field>
          <Field label="Type" error={errors.type}><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3"><Field label="Block" error={errors.block}><Select value={f.block || "IT Block"} onChange={(e) => setF({ ...f, block: e.target.value })}>{CAMPUS_BLOCKS.map((b) => <option key={b} value={b}>{b}</option>)}</Select></Field><Field label="Name" error={errors.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Floor (0 = ground)" error={errors.floor}><Input type="number" value={f.floor} onChange={(e) => setF({ ...f, floor: e.target.value })} /></Field>
          <Field label="Seating capacity" error={errors.capacity}><Input type="number" min="1" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value })} /></Field>
        </div>
        <fieldset><legend className="label">Facilities</legend>
          <div className="flex flex-wrap gap-2">{FACILITIES.map((x) => <label key={x} className={`flex min-h-[40px] cursor-pointer items-center gap-2 rounded border px-3 text-sm ${f.facilities.includes(x) ? 'border-accent bg-accent-soft' : 'border-line'}`}><input type="checkbox" className="h-4 w-4" checked={f.facilities.includes(x)} onChange={() => toggle(x)} /> {x}</label>)}</div>
        </fieldset>
        <label className="flex min-h-[44px] items-center gap-3 text-sm"><input type="checkbox" className="h-5 w-5" checked={f.bookable} onChange={(e) => setF({ ...f, bookable: e.target.checked })} /> Can be booked online</label>
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>{room ? 'Save changes' : 'Add room'}</Submit></div>
      </form>
    </Modal>
  );
}

export default function Rooms() {
  const { user } = useAuth();
  const toast = useToast();
  const manage = ['super_admin', 'campus_admin'].includes(user.role);
  const [f, setF] = useState({ q: '', block: '', type: '', min_capacity: '', facilities: [], available: false, at: '' });
  const [modal, setModal] = useState(null);
  const query = qs({ q: f.q, block: f.block, type: f.type, min_capacity: f.min_capacity, facilities: f.facilities.join(','), available: f.available ? 'true' : '', at: f.at ? toIso(f.at) : '' });
  const { data, error, loading, reload } = useLoad(() => api(`/rooms${query}`), [query]);
  const toggle = (x) => setF({ ...f, facilities: f.facilities.includes(x) ? f.facilities.filter((y) => y !== x) : [...f.facilities, x] });
  const remove = async (r) => {
    if (!window.confirm(`Remove ${r.name}? It will disappear from the directory.`)) return;
    try { await api(`/rooms/${r.id}`, { method: 'DELETE' }); toast('Room removed'); reload(); } catch (e) { toast(e.message, 'bad'); }
  };
  return (
    <>
      <PageHeader title="Classrooms and labs" subtitle={data ? `Availability shown for ${f.at ? 'the time you chose' : 'right now'}` : ''} actions={manage && <button className="btn-primary" onClick={() => setModal({})}><Plus className="h-4 w-4" aria-hidden /> Add room</button>} />
      <div className="card mb-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-5">
          <Field label="Search"><div className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-ink-soft" aria-hidden /><Input className="pl-9" placeholder="Room or name" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div></Field>
          <Field label="Block"><Select value={f.block} onChange={(e) => setF({ ...f, block: e.target.value })}><option value="">All blocks</option>{CAMPUS_BLOCKS.map((b) => <option key={b} value={b}>{b}</option>)}</Select></Field>
          <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">All types</option>{TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</Select></Field>
          <Field label="Minimum seats"><Input type="number" min="0" value={f.min_capacity} onChange={(e) => setF({ ...f, min_capacity: e.target.value })} /></Field>
          <Field label="Check availability at" hint="Leave empty for now"><Input type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {FACILITIES.map((x) => <button key={x} type="button" aria-pressed={f.facilities.includes(x)} onClick={() => toggle(x)} className={`min-h-[36px] rounded-full border px-3 text-sm ${f.facilities.includes(x) ? 'border-accent bg-accent-soft text-accent-dark' : 'border-line text-ink-soft'}`}>{x}</button>)}
          <label className="ml-auto flex min-h-[36px] items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={f.available} onChange={(e) => setF({ ...f, available: e.target.checked })} /> Only available rooms</label>
        </div>
      </div>
      <ErrorBanner error={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : !data?.rooms.length ? <div className="card"><Empty title="No rooms match" hint="Try removing a filter." /></div> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.rooms.map((r) => (
            <div key={r.id} className="card flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div><div className="font-semibold text-primary">{r.name}</div><div className="text-xs text-ink-soft"><span className="font-mono font-medium">{r.room_no}</span> · {r.block || "Campus"} · {titleCase(r.type)} · Floor {r.floor}</div></div>
                <Badge status={r.status} label={r.status === 'available' ? 'Free now' : 'In use'} />
              </div>
              {r.status === 'occupied' && <p className="text-sm text-ink-soft">{r.busy_reason} until {r.busy_kind === 'booking' ? fmtTime(r.busy_until) : r.busy_until}</p>}
              <div className="flex items-center gap-1 text-sm"><Users className="h-4 w-4 text-ink-soft" aria-hidden /> {r.capacity} seats</div>
              <div className="flex flex-wrap gap-1.5">{r.facilities.length ? r.facilities.map((x) => <span key={x} className="rounded bg-muted px-2 py-0.5 text-xs">{x}</span>) : <span className="text-xs text-ink-soft">No listed facilities</span>}</div>
              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                {r.bookable && ['faculty', 'hod', 'event_coordinator', 'campus_admin'].includes(user.role) && <Link className="btn-secondary btn-sm" to={`/bookings?tab=new&room=${r.id}`}>Book this room</Link>}
                {manage && <><button className="btn-ghost btn-sm" onClick={() => setModal(r)} aria-label={`Edit ${r.name}`}><Pencil className="h-4 w-4" /></button><button className="btn-ghost btn-sm text-bad" onClick={() => remove(r)} aria-label={`Remove ${r.name}`}><Trash2 className="h-4 w-4" /></button></>}
              </div>
            </div>
          ))}
        </div>
      )}
      {modal && <RoomForm room={modal.id ? modal : null} onClose={() => setModal(null)} onDone={reload} />}
    </>
  );
}
