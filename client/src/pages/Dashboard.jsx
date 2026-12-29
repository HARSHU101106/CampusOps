import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDateTime, ROLE_LABEL, titleCase } from '../lib/format.js';
import { Badge, Empty, ErrorBanner, PageHeader, Spinner, Stat } from '../components/ui.jsx';

const Section = ({ title, to, children }) => (
  <section className="card">
    <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-primary">{title}</h2>{to && <Link to={to} className="text-sm font-medium text-secondary hover:underline">View all</Link>}</div>
    {children}
  </section>
);
const Row = ({ to, children, right }) => (
  <li className="flex items-center justify-between gap-3 py-2.5 text-sm">
    {to ? <Link to={to} className="min-w-0 flex-1 hover:underline">{children}</Link> : <div className="min-w-0 flex-1">{children}</div>}
    {right}
  </li>
);
const List = ({ items, empty, render }) => (items?.length ? <ul className="divide-y divide-line">{items.map(render)}</ul> : <p className="py-4 text-sm text-ink-soft">{empty}</p>);
const sum = (rows, ...keys) => (rows || []).filter((r) => keys.includes(r.key)).reduce((a, r) => a + r.n, 0);

function Pending({ p, to }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <Stat label="Hall bookings" value={p.bookings} tone={p.bookings ? 'text-warn' : 'text-primary'} to="/bookings?tab=approvals" />
      <Stat label="Events" value={p.events} tone={p.events ? 'text-warn' : 'text-primary'} to="/events?tab=approvals" />
      <Stat label="Gate passes" value={p.gate_passes} tone={p.gate_passes ? 'text-warn' : 'text-primary'} to="/gate-pass?tab=approvals" />
    </div>
  );
}

const VIEWS = {
  super_admin: (d) => (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Active users" value={d.total_users} to="/admin" />
        <Stat label="Open complaints" value={d.open_complaints} tone={d.open_complaints ? 'text-warn' : 'text-primary'} to="/complaints" />
        {d.users_by_role.filter((r) => ['student', 'faculty'].includes(r.role)).map((r) => <Stat key={r.role} label={titleCase(r.role) + 's'} value={r.n} />)}
      </div>
      <h2 className="mb-2 mt-6 font-semibold text-primary">Waiting for approval</h2>
      <Pending p={d.pending} />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Section title="Users by role"><List items={d.users_by_role} empty="No users" render={(r) => <Row key={r.role} right={<span className="font-medium tabular-nums">{r.n}</span>}>{ROLE_LABEL[r.role]}</Row>} /></Section>
        <Section title="Recent activity"><List items={d.recent_activity} empty="No activity yet" render={(a, i) => <Row key={i} right={<span className="text-xs text-ink-soft">{fmtDateTime(a.created_at)}</span>}>{a.user_name || 'System'}: {titleCase(a.action)}</Row>} /></Section>
      </div>
    </>
  ),
  campus_admin: (d) => (
    <>
      <h2 className="mb-2 font-semibold text-primary">Waiting for approval</h2>
      <Pending p={d.pending} />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Section title="Today's bookings" to="/bookings?tab=calendar"><List items={d.today_bookings} empty="No approved bookings today" render={(b) => <Row key={b.id} right={<span className="text-xs text-ink-soft">{fmtDateTime(b.start_at)}</span>}><b>{b.room_name}</b> · {b.purpose}</Row>} /></Section>
        <Section title="Students outside campus" to="/movements"><List items={d.students_outside} empty="Everyone is on campus" render={(s) => <Row key={s.id} right={<Badge status={s.overdue ? 'overdue' : 'exited'} label={s.overdue ? 'Overdue' : 'Out'} />}>{s.student_name} <span className="font-mono text-xs text-ink-soft">{s.roll_no}</span></Row>} /></Section>
        <Section title="Open complaints by priority" to="/complaints">
          <div className="grid grid-cols-4 gap-2 text-center">{['urgent', 'high', 'medium', 'low'].map((k) => <div key={k}><div className="text-2xl font-semibold tabular-nums">{sum(d.complaints_by_priority, k)}</div><Badge status={k} /></div>)}</div>
        </Section>
      </div>
    </>
  ),
  hod: (d) => (
    <>
      <h2 className="mb-2 font-semibold text-primary">Waiting for you</h2>
      <Pending p={d.pending} />
      <div className="mt-4 grid grid-cols-3 gap-3">
        <Stat label="Late arrivals this month" value={d.late_this_month} to="/latecomers" />
        <Stat label="Open complaints" value={d.open_complaints} to="/complaints" />
        <Stat label="Students outside now" value={d.students_outside} to="/movements" />
      </div>
      <div className="mt-6"><Section title="Repeat latecomers" to="/latecomers?tab=repeat"><List items={d.repeat_offenders} empty="No repeat latecomers in your department" render={(s) => <Row key={s.roll_no} right={<Badge tone="warn" label={`${s.late_count} times`} />}>{s.student_name} <span className="font-mono text-xs text-ink-soft">{s.roll_no}</span></Row>} /></Section></div>
    </>
  ),
  faculty: (d) => (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="My booking requests pending" value={d.my_bookings_pending} to="/bookings" />
        <Stat label="My open complaints" value={d.my_open_complaints} to="/complaints" />
      </div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Section title="Students waiting for your approval" to="/gate-pass?tab=approvals"><List items={d.mentee_requests} empty="No gate pass requests" render={(g) => <Row key={g.id} to="/gate-pass?tab=approvals" right={<span className="text-xs text-ink-soft">{fmtDateTime(g.out_at)}</span>}>{g.student_name} · {titleCase(g.type)}</Row>} /></Section>
        <Section title="My upcoming events" to="/events?tab=mine"><List items={d.my_events} empty="No upcoming events" render={(e) => <Row key={e.id} to={`/events/${e.id}`} right={<Badge status={e.status} />}>{e.title}</Row>} /></Section>
      </div>
    </>
  ),
  student: (d) => (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Gate pass" to="/gate-pass">
          {d.active_pass ? (
            <div className="flex items-center justify-between gap-3 text-sm">
              <div><div className="font-medium">{titleCase(d.active_pass.type)} pass</div><div className="text-ink-soft">{fmtDateTime(d.active_pass.out_at)} to {fmtDateTime(d.active_pass.expected_return_at)}</div></div>
              <Badge status={d.active_pass.effective_status} />
            </div>
          ) : <Empty title="No open gate pass" hint="Need to leave campus? Request a pass from inside the campus." action={<Link className="btn-primary" to="/gate-pass">Request a pass</Link>} />}
        </Section>
        <Section title="Upcoming events I joined" to="/events?tab=registrations"><List items={d.upcoming_events} empty="You have not registered for any events yet." render={(e) => <Row key={e.id} to={`/events/${e.id}`} right={<span className="text-xs text-ink-soft">{fmtDateTime(e.start_at)}</span>}>{e.title}</Row>} /></Section>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Stat label={`Late arrivals in the last ${d.late_window_days} days`} value={d.late_count} tone={d.late_count >= 3 ? 'text-bad' : 'text-primary'} to="/latecomers" />
        <Stat label="Events open for registration" value={d.open_events} to="/events" />
      </div>
    </>
  ),
  security: (d) => (
    <>
      <Link to="/scan" className="btn-accent mb-4 w-full !min-h-[64px] text-base">Scan a gate pass</Link>
      <div className="grid grid-cols-2 gap-3"><Stat label="Late arrivals today" value={d.late_today} to="/latecomers" /><Stat label="ID cards to return" value={d.cards_to_return} to="/latecomers" /></div>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Section title="Expected to leave" to="/movements"><List items={d.expected_out_today} empty="No approved passes waiting" render={(g) => <Row key={g.id} right={<span className="text-xs text-ink-soft">{fmtDateTime(g.out_at)}</span>}>{g.student_name} <span className="font-mono text-xs text-ink-soft">{g.roll_no}</span></Row>} /></Section>
        <Section title="Outside campus now" to="/movements"><List items={d.outside_now} empty="Everyone is on campus" render={(g) => <Row key={g.id} right={<Badge status={g.overdue ? 'overdue' : 'exited'} label={g.overdue ? 'Overdue' : 'Back by ' + fmtDateTime(g.expected_return_at)} />}>{g.student_name} <span className="font-mono text-xs text-ink-soft">{g.roll_no}</span></Row>} /></Section>
      </div>
    </>
  ),
  maintenance: (d) => (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['open', 'New'], ['assigned', 'Assigned'], ['in_progress', 'In progress'], ['resolved', 'Resolved']].map(([k, l]) => <Stat key={k} label={l} value={sum(d.by_status, k)} />)}
      </div>
      <div className="mt-6"><Section title="Next jobs" to="/complaints"><List items={d.urgent} empty="Nothing waiting. Nice work." render={(c) => <Row key={c.id} to={`/complaints/${c.id}`} right={<Badge status={c.priority} />}>{c.title}<div className="text-xs text-ink-soft">{c.location || 'No location'} · {titleCase(c.status)}</div></Row>} /></Section></div>
    </>
  ),
  event_coordinator: (d) => (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Total registrations" value={d.total_registrations} />
        {['approved', 'pending', 'draft'].map((k) => <Stat key={k} label={titleCase(k) + ' events'} value={sum(d.my_events_by_status, k)} to="/events?tab=mine" />)}
      </div>
      <div className="mt-6"><Section title="Next events" to="/events?tab=mine"><List items={d.next_events} empty="You have no upcoming events. Create one to get started." render={(e) => <Row key={e.id} to={`/events/${e.id}`} right={<Badge status={e.status} />}>{e.title}<div className="text-xs text-ink-soft">{fmtDateTime(e.start_at)} · {e.registered_count}/{e.capacity} registered</div></Row>} /></Section></div>
    </>
  ),
};

export default function Dashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useLoad(() => api('/dashboard'), []);
  return (
    <>
      <PageHeader title={`Hello, ${user.name.split(' ')[0]}`} subtitle={`${ROLE_LABEL[user.role]}${user.department_name ? ' · ' + user.department_name : ''}`} />
      <ErrorBanner error={error} onRetry={reload} />
      {loading && <Spinner />}
      {data?.data.announcements?.length > 0 && (
        <Section title="Notice board" to="/notices">
          <ul className="divide-y divide-line">{data.data.announcements.map((n) => <Row key={n.id} to="/notices" right={<span className="text-xs text-ink-soft">{fmtDateTime(n.created_at)}</span>}><b>{n.title}</b><div className="line-clamp-1 text-ink-soft">{n.body}</div></Row>)}</ul>
        </Section>
      )}
      {data && <div className={data.data.announcements?.length ? 'mt-6' : ''}>{VIEWS[user.role]?.(data.data)}</div>}
      {user.role === 'student' && data?.data.latest_results?.length > 0 && (
        <div className="mt-6"><Section title="Latest results" to="/results"><List items={data.data.latest_results} empty="" render={(r) => <Row key={r.id} to="/results" right={<b className="tabular-nums">{r.absent ? 'Absent' : `${r.marks} / ${r.max_marks}`}</b>}>{r.subject}<div className="text-xs text-ink-soft">{r.title}</div></Row>} /></Section></div>
      )}
    </>
  );
}
