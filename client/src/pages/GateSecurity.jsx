import { useState } from 'react';
import { CheckCircle2, LogIn, LogOut, ShieldAlert, XCircle } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { locate, useLoad } from '../lib/hooks.js';
import { fmtDateTime, titleCase } from '../lib/format.js';
import QrScanner from '../components/QrScanner.jsx';
import { Badge, DataTable, Empty, ErrorBanner, PageHeader, Spinner, Submit, useAction, useToast } from '../components/ui.jsx';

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
  const [only, setOnly] = useState('all');
  const out = useLoad(() => api('/gatepasses?outside=true'), []);
  const log = useLoad(() => api('/gatepasses/movements'), []);
  const rows = (log.data?.movements || []).filter((m) => only === 'all' || (only === 'outside' ? m.status === 'exited' : m.effective_status === 'overdue' || m.exit_geo_ok === false || m.return_geo_ok === false));
  return (
    <>
      <PageHeader title="Movement log" subtitle="Who has left campus, who is back, and who is overdue." />
      <h2 className="mb-2 font-semibold text-primary">Outside campus now ({out.data?.passes.length ?? 0})</h2>
      <ErrorBanner error={out.error} onRetry={out.reload} />
      {out.loading && !out.data ? <Spinner /> : <DataTable rows={out.data?.passes} empty={<div className="card"><Empty title="Everyone is on campus" /></div>} columns={[
        { key: 's', label: 'Student', render: (p) => <><div className="font-medium">{p.student_name}</div><div className="font-mono text-xs text-ink-soft">{p.roll_no}</div></> },
        { key: 'exit_at', label: 'Left at', render: (p) => fmtDateTime(p.exit_at) },
        { key: 'expected_return_at', label: 'Back by', render: (p) => fmtDateTime(p.expected_return_at) },
        { key: 'st', label: 'Status', render: (p) => <Badge status={p.effective_status} /> },
      ]} />}
      <div className="mb-2 mt-8 flex items-center justify-between"><h2 className="font-semibold text-primary">All movements</h2>
        <select aria-label="Filter movements" className="input !w-auto" value={only} onChange={(e) => setOnly(e.target.value)}><option value="all">Everything</option><option value="outside">Currently outside</option><option value="flagged">Overdue or flagged</option></select></div>
      {log.loading && !log.data ? <Spinner /> : <DataTable rows={rows} empty={<div className="card"><Empty title="No movements recorded yet" /></div>} columns={[
        { key: 's', label: 'Student', render: (p) => <><div className="font-medium">{p.student_name}</div><div className="font-mono text-xs text-ink-soft">{p.roll_no}</div></> },
        { key: 'exit_at', label: 'Exit', render: (p) => <>{fmtDateTime(p.exit_at)}{p.exit_geo_ok === false && <div><Badge tone="warn" label="Scanned outside fence" /></div>}</> },
        { key: 'return_at', label: 'Return', render: (p) => <>{fmtDateTime(p.return_at)}{p.return_geo_ok === false && <div><Badge tone="warn" label="Scanned outside fence" /></div>}</> },
        { key: 'st', label: 'Status', render: (p) => <Badge status={p.effective_status} /> },
      ]} />}
    </>
  );
}
