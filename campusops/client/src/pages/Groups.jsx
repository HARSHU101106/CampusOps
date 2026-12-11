import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Crown, Plus, Send, Trash2, UserMinus, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { useLoad } from '../lib/hooks.js';
import { fmtDateTime, ROLE_LABEL, titleCase } from '../lib/format.js';
import { Badge, Empty, ErrorBanner, Field, Input, Modal, PageHeader, Select, Spinner, Submit, Textarea, useAction, useToast } from '../components/ui.jsx';

function PeoplePicker({ picked, setPicked, label = 'Add people' }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => api(`/directory${qs({ q })}`).then((r) => setFound(r.people)).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div>
      <Field label={label} hint="Type at least 2 letters of a name or roll number"><Input value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></Field>
      {found.length > 0 && <ul className="mt-1 max-h-48 overflow-auto rounded border border-line bg-white">{found.filter((p) => !picked.some((x) => x.id === p.id)).map((p) => (
        <li key={p.id}><button type="button" className="flex min-h-[44px] w-full items-center justify-between px-3 text-left text-sm hover:bg-muted" onClick={() => { setPicked([...picked, p]); setQ(''); setFound([]); }}><span>{p.name}</span><span className="text-xs text-ink-soft">{p.roll_no || ROLE_LABEL[p.role]} · {p.department_name || ''}</span></button></li>))}</ul>}
      {picked.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{picked.map((p) => <button key={p.id} type="button" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))} className="rounded-full bg-primary-soft px-3 py-1 text-sm text-primary" aria-label={`Remove ${p.name}`}>{p.name} ×</button>)}</div>}
    </div>
  );
}

function CreateModal({ onClose, onDone }) {
  const { user } = useAuth();
  const { busy, run } = useAction();
  const student = user.role === 'student';
  const [f, setF] = useState({ name: '', description: '', kind: student ? 'club' : 'class' });
  const [people, setPeople] = useState([]);
  const [errors, setErrors] = useState({});
  const submit = async (e) => {
    e.preventDefault(); setErrors({});
    const r = await run(async () => { try { return await api('/groups', { method: 'POST', body: { ...f, member_ids: people.map((p) => p.id) } }); } catch (err) { setErrors(err.fields || {}); throw err; } }, 'Group created');
    if (r) { onDone(r.id); onClose(); }
  };
  return (
    <Modal title="Create a group" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Group name" error={errors.name}><Input value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="About (optional)"><Textarea rows={2} value={f.description} maxLength={300} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Type" error={errors.kind}><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{(student ? ['club', 'project', 'custom'] : ['class', 'club', 'project', 'staff', 'custom']).map((k) => <option key={k} value={k}>{titleCase(k)}</option>)}</Select></Field>
        <PeoplePicker picked={people} setPicked={setPeople} />
        {student && <p className="text-xs text-ink-soft">Students can add other students. Ask a staff member to add staff.</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={onClose}>Cancel</button><Submit busy={busy}>Create group</Submit></div>
      </form>
    </Modal>
  );
}

function Chat({ id }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const info = useLoad(() => api(`/groups/${id}`), [id]);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [newPeople, setNewPeople] = useState([]);
  const [showMembers, setShowMembers] = useState(false);
  const { busy, run } = useAction();
  const end = useRef(null);
  const lastId = useRef(0);

  const poll = async (reset = false) => {
    try {
      const r = await api(`/groups/${id}/messages${qs({ after: reset ? 0 : lastId.current })}`);
      if (reset) setMessages(r.messages); else if (r.messages.length) setMessages((m) => [...m, ...r.messages]);
      if (r.messages.length) lastId.current = r.messages[r.messages.length - 1].id;
    } catch { /* keep what we have */ }
  };
  useEffect(() => { lastId.current = 0; poll(true); const t = setInterval(() => poll(false), 8000); return () => clearInterval(t); }, [id]); // eslint-disable-line
  useEffect(() => { end.current?.scrollIntoView?.({ block: "end" }); }, [messages.length]);

  if (info.loading && !info.data) return <Spinner />;
  if (info.error) return <><Link to="/groups" className="mb-4 inline-flex items-center gap-1 text-sm text-secondary"><ArrowLeft className="h-4 w-4" aria-hidden /> Groups</Link><ErrorBanner error={info.error} onRetry={info.reload} /></>;
  const { group, members, my_role, moderator } = info.data;
  const isAdmin = my_role === 'admin' || moderator;

  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    const ok = await run(() => api(`/groups/${id}/messages`, { method: 'POST', body: { body: text } }));
    if (ok) { setText(''); poll(); }
  };
  const del = async (m) => { try { await api(`/groups/${id}/messages/${m.id}`, { method: 'DELETE' }); setMessages((x) => x.filter((y) => y.id !== m.id)); } catch (e) { toast(e.message, 'bad'); } };
  const addPeople = async () => { const ok = await run(() => api(`/groups/${id}/members`, { method: 'POST', body: { user_ids: newPeople.map((p) => p.id) } }), 'People added'); if (ok) { setNewPeople([]); setAdding(false); info.reload(); } };
  const removeMember = async (m) => { if (!window.confirm(m.id === user.id ? 'Leave this group?' : `Remove ${m.name}?`)) return; try { await api(`/groups/${id}/members/${m.id}`, { method: 'DELETE' }); toast('Done'); if (m.id === user.id) nav('/groups'); else info.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const toggleAdmin = async (m) => { try { await api(`/groups/${id}/members/${m.id}`, { method: 'PATCH', body: { role: m.role === 'admin' ? 'member' : 'admin' } }); info.reload(); } catch (e) { toast(e.message, 'bad'); } };
  const archive = async () => { if (!window.confirm('Archive this group? Members will no longer see it.')) return; try { await api(`/groups/${id}`, { method: 'DELETE' }); toast('Group archived'); nav('/groups'); } catch (e) { toast(e.message, 'bad'); } };

  return (
    <>
      <Link to="/groups" className="mb-3 inline-flex min-h-[44px] items-center gap-1 text-sm font-medium text-secondary"><ArrowLeft className="h-4 w-4" aria-hidden /> All groups</Link>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card flex h-[70vh] flex-col lg:col-span-2">
          <div className="mb-3 flex items-start justify-between gap-2 border-b border-line pb-3">
            <div><h1 className="text-xl font-semibold text-primary">{group.name}</h1>{group.description && <p className="text-sm text-ink-soft">{group.description}</p>}</div>
            <button className="btn-secondary btn-sm lg:hidden" onClick={() => setShowMembers((s) => !s)}><Users className="h-4 w-4" aria-hidden /> {members.length}</button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto pr-1" aria-live="polite">
            {!messages.length && <Empty title="No messages yet" hint="Say hello to the group." />}
            {messages.map((m) => { const mine = m.user_id === user.id; return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : ''}`}>
                <div className={`max-w-[85%] rounded-lg px-3 py-2 ${mine ? 'bg-primary text-white' : 'bg-muted'}`}>
                  <div className={`text-xs ${mine ? 'text-white/70' : 'text-ink-soft'}`}>{mine ? 'You' : m.user_name}{m.user_role !== 'student' && !mine ? ` (${ROLE_LABEL[m.user_role]})` : ''} · {fmtDateTime(m.created_at)}</div>
                  <p className="whitespace-pre-line break-words">{m.body}</p>
                  {(mine || isAdmin) && <button className={`mt-1 text-xs underline ${mine ? 'text-white/70' : 'text-ink-soft'}`} onClick={() => del(m)}>Delete</button>}
                </div>
              </div>); })}
            <div ref={end} />
          </div>
          {my_role ? (
            <form onSubmit={send} className="mt-3 flex gap-2">
              <label className="sr-only" htmlFor="msg">Message</label>
              <input id="msg" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message" maxLength={1000} autoComplete="off" />
              <Submit busy={busy} className="btn-primary shrink-0" aria-label="Send"><Send className="h-4 w-4" aria-hidden /></Submit>
            </form>
          ) : <p className="mt-3 rounded bg-warn-soft p-3 text-sm text-warn">You are viewing this group as an administrator. Join it to post.</p>}
        </section>
        <aside className={`card space-y-3 ${showMembers ? '' : 'hidden'} lg:block`}>
          <div className="flex items-center justify-between"><h2 className="font-semibold text-primary">Members ({members.length})</h2>{isAdmin && <button className="btn-secondary btn-sm" onClick={() => setAdding((a) => !a)}><UserPlus className="h-4 w-4" aria-hidden /> Add</button>}</div>
          {adding && <div className="space-y-2 rounded border border-line p-3"><PeoplePicker picked={newPeople} setPicked={setNewPeople} label="Find people" /><button className="btn-primary btn-sm" disabled={!newPeople.length || busy} onClick={addPeople}>Add {newPeople.length || ''} selected</button></div>}
          <ul className="divide-y divide-line">{members.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <div className="min-w-0"><div className="truncate font-medium">{m.name}{m.role === 'admin' && <Crown className="ml-1 inline h-3.5 w-3.5 text-warn" aria-label="Group admin" />}</div><div className="text-xs text-ink-soft">{m.roll_no || ROLE_LABEL[m.user_role]}</div></div>
              <div className="flex shrink-0 gap-1">
                {isAdmin && m.id !== user.id && <button className="btn-ghost btn-sm !px-2" onClick={() => toggleAdmin(m)}>{m.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>}
                {(isAdmin || m.id === user.id) && my_role && <button className="btn-ghost btn-sm !px-2 text-bad" onClick={() => removeMember(m)} aria-label={m.id === user.id ? 'Leave group' : `Remove ${m.name}`}><UserMinus className="h-4 w-4" /></button>}
              </div>
            </li>))}</ul>
          {isAdmin && <button className="btn-ghost btn-sm w-full text-bad" onClick={archive}><Trash2 className="h-4 w-4" aria-hidden /> Archive group</button>}
          {moderator && !my_role && <p className="text-xs text-ink-soft">Administrators can review groups to keep them safe.</p>}
        </aside>
      </div>
    </>
  );
}

export default function Groups() {
  const { id } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [all, setAll] = useState(false);
  const [modal, setModal] = useState(false);
  const canCreate = !['security', 'maintenance'].includes(user.role);
  const moderator = ['campus_admin', 'super_admin'].includes(user.role);
  const list = useLoad(() => (id ? Promise.resolve({ groups: [] }) : api(`/groups${qs({ all: all ? 'true' : '' })}`)), [id, all]);
  if (id) return <Chat id={id} />;
  return (
    <>
      <PageHeader title="Groups" subtitle="Class, club, project and staff groups with a shared message board" actions={canCreate && <button className="btn-primary" onClick={() => setModal(true)}><Plus className="h-4 w-4" aria-hidden /> New group</button>} />
      {moderator && <label className="mb-4 flex min-h-[44px] items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={all} onChange={(e) => setAll(e.target.checked)} /> Show every group (moderation)</label>}
      <ErrorBanner error={list.error} onRetry={list.reload} />
      {list.loading && !list.data ? <Spinner /> : !list.data?.groups.length ? <div className="card"><Empty title="You are not in any groups yet" hint={canCreate ? 'Create one for your class, club or project.' : 'Staff or classmates can add you to a group.'} /></div> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.data.groups.map((g) => (
          <Link key={g.id} to={`/groups/${g.id}`} className="card flex flex-col gap-2 transition-shadow hover:shadow-md">
            <div className="flex items-start justify-between gap-2"><h2 className="font-semibold text-primary">{g.name}</h2><Badge tone="info" label={titleCase(g.kind)} /></div>
            {g.description && <p className="line-clamp-2 text-sm text-ink-soft">{g.description}</p>}
            <p className="mt-auto flex items-center gap-2 pt-2 text-xs text-ink-soft"><Users className="h-4 w-4" aria-hidden /> {g.member_count} members{g.last_message_at ? ` · active ${fmtDateTime(g.last_message_at)}` : ''}</p>
          </Link>))}</div>
      )}
      {modal && <CreateModal onClose={() => setModal(false)} onDone={(gid) => nav(`/groups/${gid}`)} />}
    </>
  );
}
