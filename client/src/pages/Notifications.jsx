import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { api } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDateTime } from '../lib/format.js';
import { Empty, ErrorBanner, PageHeader, Spinner } from '../components/ui.jsx';

export default function Notifications() {
  const { data, error, loading, reload } = useLoad(() => api('/notifications'), []);
  const refresh = () => { window.dispatchEvent(new Event('campusops:notifications')); reload(); };
  const open = (n) => { if (!n.read_at) api(`/notifications/${n.id}/read`, { method: 'PATCH' }).then(refresh).catch(() => {}); };
  const readAll = () => api('/notifications/read-all', { method: 'POST' }).then(refresh);
  return (
    <>
      <PageHeader title="Notifications" actions={data?.unread > 0 && <button className="btn-secondary" onClick={readAll}>Mark all as read</button>} />
      <ErrorBanner error={error} onRetry={reload} />
      {loading && !data ? <Spinner /> : !data?.notifications.length ? <div className="card"><Empty icon={Bell} title="You are all caught up" hint="Approvals, updates and reminders will appear here." /></div> : (
        <ul className="divide-y divide-line overflow-hidden rounded border border-line bg-white">
          {data.notifications.map((n) => {
            const body = (<><div className="flex items-start gap-3"><span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${n.read_at ? 'bg-transparent' : 'bg-secondary'}`} aria-label={n.read_at ? 'Read' : 'Unread'} /><div className="min-w-0 flex-1"><div className={n.read_at ? '' : 'font-semibold'}>{n.title}</div>{n.body && <p className="text-sm text-ink-soft">{n.body}</p>}<div className="mt-1 text-xs text-ink-soft">{fmtDateTime(n.created_at)}</div></div></div></>);
            return <li key={n.id}>{n.link ? <Link to={n.link} onClick={() => open(n)} className="block px-4 py-3 hover:bg-surface">{body}</Link> : <button className="block w-full px-4 py-3 text-left hover:bg-surface" onClick={() => open(n)}>{body}</button>}</li>;
          })}
        </ul>
      )}
    </>
  );
}
