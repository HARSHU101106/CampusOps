import { useState } from 'react';
import { CheckCircle2, Download, LogIn, LogOut, ShieldAlert, XCircle } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api, qs } from '../lib/api.js';
import { locate, useLoad } from '../lib/hooks.js';
import { fmtDateTime, titleCase } from '../lib/format.js';
import QrScanner from '../components/QrScanner.jsx';
import { Badge, DataTable, Empty, ErrorBanner, Field, Input, PageHeader, Select, Spinner, Submit, useAction, useToast } from '../components/ui.jsx';

export function GateScan() {
  const { settings } = useAuth();
  const toast = useToast();
  const { busy, run } = useAction();
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);

  const lookup = async (code) => {
    setError(null); setDone(null);
    try { setResult(await api(`/gatepasses/lookup/${encodeURIComponent(code)}`)); }
    catch (e) { setResult(null); setError(e); }
  };
  const confirm = async () => {
    const { pass, verdict } = result;
    let pos = {};
    try { const p = await locate(); pos = { lat: p.lat, lng: p.lng }; }
    catch { if (settings?.demoMode && settings.geofence) pos = { lat: settings.geofence.lat, lng: settings.geofence.lng }; }
    const r = await run(() => api(`/gatepasses/${pass.id}/${verdict.action}`, { method: 'POST', body: pos }));
    if (r) {
      setDone({ action: verdict.action, name: pass.student_name, geo: r.geo_ok });
      toast(verdict.action === 'exit' ? 'Exit recorded' : 'Return recorded');
      setResult(null);
    }
  };

  return (
    <>
      <PageHeader title="Gate scan" subtitle="Scan a student's gate pass QR when they leave or come back." />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card"><QrScanner onCode={lookup} paused={!!result} placeholder="Paste or type the pass code" /></div>
        <div>
          <ErrorBanner error={error} />
          {done && (
            <div className="card border-ok/40 bg-ok-soft text-ok" role="status">
              <div className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-5 w-5" aria-hidden /> {done.action === 'exit' ? 'Exit' : 'Return'} recorded for {done.name}</div>
              {done.geo === false && <p className="mt-2 flex items-center gap-2 text-sm text-warn"><ShieldAlert className="h-4 w-4" aria-hidden /> This device was outside the campus boundary when you scanned. The log has been flagged.</p>}
              <p className="mt-2 text-sm">Ready for the next student.</p>
            </div>
          )}
          {result && (
            <div className="card space-y-4">
              <div className={`flex items-center gap-2 rounded p-3 text-sm font-medium ${result.verdict.ok ? 'bg-ok-soft text-ok' : 'bg-bad-soft text-bad'}`}>
                {result.verdict.ok ? <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> : <XCircle className="h-5 w-5 shrink-0" aria-hidden />} {result.verdict.message}
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <div><dt className="text-ink-soft">Student</dt><dd className="text-lg font-semibold">{result.pass.student_name}</dd></div>
                <div><dt className="text-ink-soft">Roll number</dt><dd className="font-mono text-lg">{result.pass.roll_no}</dd></div>
                <div><dt className="text-ink-soft">Department</dt><dd>{result.pass.department_name}{result.pass.year ? `, year ${result.pass.year}` : ''}</dd></div>
                <div><dt className="text-ink-soft">Approved by</dt><dd>{result.pass.approver_name || '–'}</dd></div>
                <div><dt className="text-ink-soft">Pass type</dt><dd>{titleCase(result.pass.type)}: {result.pass.reason}</dd></div>
                <div><dt className="text-ink-soft">Status</dt><dd><Badge status={result.pass.effective_status} /></dd></div>
                <div><dt className="text-ink-soft">Leave</dt><dd>{fmtDateTime(result.pass.out_at)}</dd></div>
                <div><dt className="text-ink-soft">Back by</dt><dd>{fmtDateTime(result.pass.expected_return_at)}</dd></div>
              </dl>
              <div className="flex gap-2">
                {result.verdict.ok && <Submit busy={busy} type="button" onClick={confirm} className={`${result.verdict.action === 'exit' ? 'btn-primary' : 'btn-accent'} flex-1 !min-h-[52px]`}>{result.verdict.action === 'exit' ? <><LogOut className="h-4 w-4" aria-hidden /> Let student out</> : <><LogIn className="h-4 w-4" aria-hidden /> Log return</>}</Submit>}
                <button className="btn-secondary" onClick={() => setResult(null)}>Scan another</button>
              </div>
            </div>
          )}
          {!result && !done && !error && <div className="card"><Empty title="Waiting for a scan" hint="The student's details and pass status will appear here." /></div>}
        </div>
      </div>
    </>
  );
}

export function Movements() {
  const [f, setF] = useState({ q: '', status: '', from: '', to: '' });
  const [page, setPage] = useState(0);
  const size = 25;
  const out = useLoad(() => api('/gatepasses?outside=true'), []);
  const log = useLoad(() => api(`/gatepasses/movements${qs({ ...f, limit: size, offset: page * size })}`), [f.q, f.status, f.from, f.to, page]);
  const change = (k) => (e) => { setPage(0); setF({ ...f, [k]: e.target.value }); };
  const total = log.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / size));
  const who = (p) => <><div className="font-medium">{p.student_name}</div><div className="font-mono text-xs text-ink-soft">{p.roll_no}</div></>;
  return (
    <>
      <PageHeader title="Movement log" subtitle="Every exit and return is kept permanently. Search any date range." />
      <h2 className="mb-2 font-semibold text-primary">Outside campus now ({out.data?.passes.length ?? 0})</h2>
      <ErrorBanner error={out.error} onRetry={out.reload} />
      {out.loading && !out.data ? <Spinner /> : <DataTable rows={out.data?.passes} empty={<div className="card"><Empty title="Everyone is on campus" /></div>} columns={[
        { key: 's', label: 'Student', render: who },
        { key: 'exit_at', label: 'Left at', render: (p) => fmtDateTime(p.exit_at) },
        { key: 'expected_return_at', label: 'Back by', render: (p) => fmtDateTime(p.expected_return_at) },
        { key: 'st', label: 'Status', render: (p) => <Badge status={p.effective_status} /> },
      ]} />}
      <div className="mb-3 mt-8 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold text-primary">History ({total} records)</h2>
        <a className="btn-secondary btn-sm" href={`/api/gatepasses/movements${qs({ ...f, format: 'csv' })}`}><Download className="h-4 w-4" aria-hidden /> Download CSV</a></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Field label="Search"><Input placeholder="Name or roll no" value={f.q} onChange={change('q')} /></Field>
        <Field label="From"><Input type="date" value={f.from} onChange={change('from')} /></Field>
        <Field label="To"><Input type="date" value={f.to} onChange={change('to')} /></Field>
        <Field label="Show"><Select value={f.status} onChange={change('status')}><option value="">Everything</option><option value="outside">Currently outside</option><option value="returned">Returned</option><option value="late">Late or overdue</option><option value="flagged">Scanned outside the fence</option></Select></Field>
      </div>
      <ErrorBanner error={log.error} onRetry={log.reload} />
      {log.loading && !log.data ? <Spinner /> : <DataTable rows={log.data?.movements} empty={<div className="card"><Empty title="No movements match" hint="Try a wider date range." /></div>} columns={[
        { key: 's', label: 'Student', render: who },
        { key: 'exit_at', label: 'Exit', render: (p) => <>{fmtDateTime(p.exit_at)}{p.exit_geo_ok === false && <div><Badge tone="warn" label="Scanned outside fence" /></div>}</> },
        { key: 'return_at', label: 'Return', render: (p) => <>{fmtDateTime(p.return_at)}{p.return_geo_ok === false && <div><Badge tone="warn" label="Scanned outside fence" /></div>}</> },
        { key: 'reason', label: 'Reason', render: (p) => `${titleCase(p.type)}: ${p.reason}` },
        { key: 'st', label: 'Status', render: (p) => <Badge status={p.effective_status} /> },
      ]} />}
      {total > size && <div className="mt-3 flex items-center justify-between text-sm"><button className="btn-secondary btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} of {pages}</span><button className="btn-secondary btn-sm" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
    </>
  );
}
