import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Info, Loader2, X, XCircle, Ban, LogOut, LogIn, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { titleCase } from '../lib/format.js';

export const Spinner = ({ label = 'Loading' }) => (
  <div className="flex items-center justify-center gap-2 py-10 text-ink-soft" role="status">
    <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> <span className="text-sm">{label}…</span>
  </div>
);

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded border border-bad/30 bg-bad-soft p-3 text-sm text-bad">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="flex-1">{error.message || String(error)}</div>
      {onRetry && <button className="font-medium underline" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export const Empty = ({ title, hint, action, icon: Icon = Info }) => (
  <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
    <Icon className="h-8 w-8 text-line" aria-hidden />
    <p className="font-medium">{title}</p>
    {hint && <p className="max-w-sm text-sm text-ink-soft">{hint}</p>}
    {action}
  </div>
);

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold text-primary">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// Status badges always pair colour with an icon and a text label.
const TONES = {
  ok: ['bg-ok-soft text-ok', CheckCircle2], warn: ['bg-warn-soft text-warn', Clock], bad: ['bg-bad-soft text-bad', XCircle],
  info: ['bg-primary-soft text-primary', Info], neutral: ['bg-muted text-ink-soft', Ban],
};
const STATUS_TONE = {
  approved: 'ok', registered: 'ok', returned: 'ok', resolved: 'ok', closed: 'neutral', available: 'ok', collected: 'warn', attended: 'ok',
  pending: 'warn', open: 'warn', assigned: 'info', in_progress: 'info', not_collected: 'neutral', exited: 'info', draft: 'neutral',
  rejected: 'bad', cancelled: 'neutral', expired: 'neutral', overdue: 'bad', occupied: 'bad', urgent: 'bad', high: 'warn', medium: 'info', low: 'neutral',
};
const STATUS_ICON = { exited: LogOut, returned: LogIn, overdue: AlertTriangle, urgent: AlertTriangle };
export function Badge({ status, label, tone }) {
  const t = tone || STATUS_TONE[status] || 'neutral';
  const [cls, Icon] = TONES[t];
  const I = STATUS_ICON[status] || Icon;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${cls}`}>
      <I className="h-3.5 w-3.5" aria-hidden /> {label || titleCase(status)}
    </span>
  );
}

export function Field({ label, error, hint, children, htmlFor }) {
  const id = useId();
  const child = isValidElement(children)
    ? cloneElement(children, {
        id: htmlFor || id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? id + '-e' : undefined,
        className: `${children.props.className || ''} ${error ? 'input-error' : ''}`.trim(),
      })
    : children;
  return (
    <div>
      <label className="label" htmlFor={htmlFor || id}>{label}</label>
      {child}
      {hint && !error && <p className="mt-1 text-xs text-ink-soft">{hint}</p>}
      {error && <p id={id + '-e'} className="mt-1 text-xs font-medium text-bad">{error}</p>}
    </div>
  );
}

export const Input = (p) => <input {...p} className={`input ${p.className || ''}`} />;
export const Select = ({ children, ...p }) => <select {...p} className={`input ${p.className || ''}`}>{children}</select>;
export const Textarea = (p) => <textarea rows={3} {...p} className={`input py-2 ${p.className || ''}`} />;

export function Modal({ title, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector('input,select,textarea,button')?.focus();
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`max-h-[92vh] w-full overflow-y-auto rounded-t-xl bg-white p-5 shadow-xl sm:rounded ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'}`}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-primary">{title}</h2>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)}
          className={`min-h-[44px] whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors ${value === t.key ? 'border-accent text-primary' : 'border-transparent text-ink-soft hover:text-primary'}`}>
          {t.label}{t.count ? <span className="ml-2 rounded-full bg-warn-soft px-2 py-0.5 text-xs text-warn">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** columns: [{ key, label, render?(row), className? }]. Becomes stacked cards on phones. */
export function DataTable({ columns, rows, rowKey = 'id', empty }) {
  if (!rows?.length) return empty || <Empty title="Nothing here yet" />;
  return (
    <div className="overflow-x-auto rounded border border-line bg-white">
      <table className="stack w-full min-w-0 text-left md:min-w-[640px]">
        <thead className="sticky top-0 bg-muted"><tr>{columns.map((c) => <th key={c.key} className="th" scope="col">{c.label}</th>)}</tr></thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r[rowKey]} className="hover:bg-surface">
              {columns.map((c) => <td key={c.key} data-label={c.hideLabel ? '' : c.label} className={`td ${c.className || ''}`}>{c.render ? c.render(r) : r[c.key] ?? '–'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const Stat = ({ label, value, tone = 'text-primary', to, children }) => {
  const body = (
    <div className="card h-full">
      <div className={`text-3xl font-semibold tabular-nums ${tone}`}>{value}</div>
      <div className="mt-1 text-sm text-ink-soft">{label}</div>
      {children}
    </div>
  );
  return to ? <Link to={to} className="block rounded hover:shadow-sm focus-visible:outline-secondary">{body}</Link> : body;
};

// ---- Toasts ----
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, kind = 'ok') => {
    const id = Math.random();
    setItems((s) => [...s, { id, message, kind }]);
    setTimeout(() => setItems((s) => s.filter((i) => i.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex max-w-md items-center gap-2 rounded px-4 py-3 text-sm text-white shadow-lg ${t.kind === 'ok' ? 'bg-primary' : 'bg-bad'}`}>
            {t.kind === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />} {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Wraps an async action: disables the button, shows toasts, returns result or undefined. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (fn, success) => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) toast(success);
      return r ?? true;
    } catch (e) {
      toast(e.message || 'Something went wrong', 'bad');
      return undefined;
    } finally { setBusy(false); }
  };
  return { busy, run };
}

export function Submit({ busy, children, className = 'btn-primary', ...p }) {
  return (
    <button type="submit" disabled={busy} className={className} {...p}>
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {children}
    </button>
  );
}

/** A decision dialog used for approve/reject with an optional note. */
export function DecisionModal({ title, decision, onClose, onSubmit }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const { busy, run } = useAction();
  const reject = decision === 'rejected';
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={async (e) => {
        e.preventDefault();
        if (reject && !note.trim()) return setErr('Add a reason so the requester knows what to change');
        const ok = await run(() => onSubmit(note.trim()));
        if (ok) onClose();
      }} className="space-y-4">
        <Field label={reject ? 'Reason for rejecting' : 'Note (optional)'} error={err}>
          <Textarea value={note} onChange={(e) => { setNote(e.target.value); setErr(''); }} maxLength={300} />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <Submit busy={busy} className={reject ? 'btn-danger' : 'btn-accent'}>{reject ? 'Reject' : 'Approve'}</Submit>
        </div>
      </form>
    </Modal>
  );
}
