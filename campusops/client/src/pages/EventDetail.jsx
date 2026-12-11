import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarDays, Download, MapPin, Star, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDateTime } from '../lib/format.js';
import { Badge, DataTable, Empty, ErrorBanner, Field, Input, Spinner, Submit, Textarea, useAction, useToast } from '../components/ui.jsx';

function RegisterPanel({ event, mine, onDone }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const [team, setTeam] = useState('');
  const [members, setMembers] = useState('');
  const [errors, setErrors] = useState({});
  if (mine) {
    const cancel = () => window.confirm('Cancel your registration?') && run(() => api(`/events/${event.id}/register`, { method: 'DELETE' }), 'Registration cancelled').then((ok) => ok && onDone());
    return (
      <div className="card space-y-3 bg-ok-soft"><div className="flex items-center gap-2 font-semibold text-ok"><Badge status="registered" label="You are registered" /></div>
        {mine.team_name && <p className="text-sm">Team: <b>{mine.team_name}</b></p>}
        <p className="text-sm text-ink-soft">Your entry QR is under <Link className="font-medium text-secondary underline" to="/events?tab=registrations">My registrations</Link>.</p>
        {new Date(event.start_at) > new Date() && <button className="btn-secondary btn-sm" onClick={cancel}>Cancel registration</button>}
      </div>
    );
  }
  const closed = new Date(event.start_at) <= new Date() || event.status !== 'approved';
  const full = event.registered_count >= event.capacity;
  if (closed || full) return <div className="card"><Empty title={closed ? 'Registration is closed' : 'This event is full'} /></div>;
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const body = event.is_team ? { team_name: team, member_roll_nos: members.split(/[\s,;]+/).filter(Boolean) } : {};
    const ok = await run(async () => { try { await api(`/events/${event.id}/register`, { method: 'POST', body }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Registered');
    if (ok) onDone();
  };
  return (
    <form onSubmit={submit} className="card space-y-4" noValidate>
      <h2 className="font-semibold text-primary">{event.is_team ? 'Register your team' : 'Register'}</h2>
      {event.is_team && <>
        <Field label="Team name" error={errors.team_name}><Input value={team} onChange={(e) => setTeam(e.target.value)} /></Field>
        <Field label="Other team members' roll numbers" error={errors.member_roll_nos} hint={`Teams of ${event.team_min} to ${event.team_max} including you. Separate roll numbers with commas.`}><Textarea rows={2} value={members} onChange={(e) => setMembers(e.target.value)} placeholder="CS24002, CS24003" /></Field>
        <p className="text-xs text-ink-soft">Everyone listed is registered with you and gets their own entry QR.</p></>}
      <Submit busy={busy} className="btn-accent w-full">{event.is_team ? 'Register team' : 'Register for this event'}</Submit>
    </form>
  );
}

function Manage({ event }) {
  const toast = useToast();
  const parts = useLoad(() => api(`/events/${event.id}/registrations`), [event.id]);
  const fb = useLoad(() => api(`/events/${event.id}/feedback`), [event.id]);
  return (
    <div className="mt-6 space-y-6">
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-primary">Participants ({parts.data?.participants.length ?? 0})</h2>
          <a className="btn-secondary btn-sm" href={`/api/events/${event.id}/registrations?format=csv`}><Download className="h-4 w-4" aria-hidden /> Download list</a></div>
        <ErrorBanner error={parts.error} />
        {parts.loading ? <Spinner /> : <DataTable rows={parts.data?.participants} empty={<div className="card"><Empty title="No registrations yet" /></div>} columns={[
          { key: 'name', label: 'Name', render: (p) => <>{p.name}{p.is_leader && <span className="ml-2 text-xs text-ink-soft">(leader)</span>}</> }, { key: 'roll_no', label: 'Roll no', render: (p) => <span className="font-mono">{p.roll_no}</span> },
          { key: 'team_name', label: 'Team' }, { key: 'attended_at', label: 'Attendance', render: (p) => p.attended_at ? <Badge status="attended" label="Present" /> : <Badge status="pending" label="Not yet" /> },
          { key: 'cert', label: 'Certificate', hideLabel: false, render: (p) => p.attended_at && new Date(event.end_at) < new Date() ? <a className="font-medium text-secondary hover:underline" href={`/api/events/${event.id}/certificate?reg=${p.id}`}>Download</a> : '–' },
        ]} />}
      </section>
      <section>
        <h2 className="mb-2 font-semibold text-primary">Feedback</h2>
        {fb.loading ? <Spinner /> : !fb.data?.count ? <div className="card"><Empty title="No feedback yet" hint="Participants can leave feedback after they are checked in." /></div> : (
          <div className="card"><div className="flex items-center gap-2 text-2xl font-semibold"><Star className="h-6 w-6 text-warn" aria-hidden /> {fb.data.average} <span className="text-sm font-normal text-ink-soft">average from {fb.data.count} responses</span></div>
            <ul className="mt-3 divide-y divide-line">{fb.data.comments.map((c, i) => <li key={i} className="py-2 text-sm"><b>{c.rating}/5</b> · {c.comment}</li>)}</ul></div>
        )}
      </section>
    </div>
  );
}

export default function EventDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api(`/events/${id}`), [id]);
  if (loading && !data) return <Spinner />;
  if (error) return <><Link to="/events" className="mb-4 inline-flex items-center gap-1 text-sm text-secondary"><ArrowLeft className="h-4 w-4" aria-hidden /> Events</Link><ErrorBanner error={error} onRetry={reload} /></>;
  const { event: e, my_registration: mine, can_manage: manage } = data;
  return (
    <>
      <Link to="/events" className="mb-4 inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-secondary"><ArrowLeft className="h-4 w-4" aria-hidden /> All events</Link>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-2 flex flex-wrap items-center gap-2"><Badge status={e.status} />{e.is_team && <Badge tone="info" label={`Team of ${e.team_min}-${e.team_max}`} />}<span className="text-sm text-ink-soft">{e.category}</span></div>
          <h1 className="text-3xl font-semibold text-primary">{e.title}</h1>
          <p className="mt-4 whitespace-pre-line leading-relaxed">{e.description}</p>
          <dl className="mt-5 space-y-2 text-sm">
            <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-ink-soft" aria-hidden /> {fmtDateTime(e.start_at)} to {fmtDateTime(e.end_at)}</div>
            <div className="flex items-center gap-2"><MapPin className="h-4 w-4 text-ink-soft" aria-hidden /> {e.room_name || 'Venue to be announced'}</div>
            <div className="flex items-center gap-2"><Users className="h-4 w-4 text-ink-soft" aria-hidden /> {e.registered_count}/{e.capacity} registered · organised by {e.organizer_name}</div>
          </dl>
          {e.decision_note && <p className="mt-4 rounded bg-warn-soft p-3 text-sm text-warn">Reviewer note: {e.decision_note}</p>}
        </div>
        {user.role === 'student' && <div><RegisterPanel event={e} mine={mine} onDone={reload} /></div>}
      </div>
      {manage && e.status !== 'draft' && <Manage event={e} />}
    </>
  );
}
