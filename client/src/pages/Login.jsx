import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { Field, Input, Submit, ErrorBanner } from '../components/ui.jsx';

const DEMO = [
  ['Student (Shift I - CS)', 'student@sdnbvc.edu.in'],
  ['Student (Shift II - BBA)', 'gayathri@sdnbvc.edu.in'],
  ['Faculty (IT Block - CS)', 'faculty.cs@sdnbvc.edu.in'],
  ['HOD (Computer Science)', 'hod.cs@sdnbvc.edu.in'],
  ['Security (Main Gate)', 'security@sdnbvc.edu.in'],
  ['Campus Admin', 'campusadmin@sdnbvc.edu.in'],
  ['Event Coordinator', 'coordinator@sdnbvc.edu.in'],
  ['Maintenance (Electrical)', 'electrical@sdnbvc.edu.in'],
  ['Principal / Super Admin', 'admin@sdnbvc.edu.in'],
];

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await login(email, password); } catch (err) { setError(err); } finally { setBusy(false); }
  };

  return (
    <div className="grid min-h-screen md:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary p-10 text-white md:flex">
        <div className="flex items-center gap-2 text-xl font-semibold"><span className="grid h-9 w-9 place-items-center rounded bg-accent">C</span> CampusOps</div>
        <div>
          <h1 className="max-w-md text-4xl font-semibold leading-tight">SDNB Vaishnav College for Women (Autonomous), Chromepet.</h1>
          <p className="mt-4 max-w-md text-white/75">Unified campus operations across Aided, Shift I & Shift II — covering Golden Jubilee, IT, Aided, Evening, Autonomous, Garden & Media Blocks, Main Auditorium, Indoor Stadium, and Girls Hostel.</p>
        </div>
        <p className="text-sm text-white/60">Sign in with your @sdnbvc.edu.in institutional account.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold text-primary">Sign in</h2>
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
            <ErrorBanner error={error} />
            <Field label="Email"><Input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
            <Field label="Password">
              <div className="relative">
                <Input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="pr-12" />
                <button type="button" className="absolute right-1 top-1 grid h-[38px] w-10 place-items-center text-ink-soft" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </Field>
            <Submit busy={busy} className="btn-primary w-full">Sign in</Submit>
          </form>
          <details className="mt-8 rounded border border-line bg-white p-3 text-sm">
            <summary className="cursor-pointer font-medium text-primary">Demo accounts (password: Campus@123)</summary>
            <div className="mt-3 grid gap-1">
              {DEMO.map(([r, em]) => (
                <button key={em} type="button" className="flex min-h-[40px] items-center justify-between rounded px-2 text-left hover:bg-muted" onClick={() => { setEmail(em); setPassword('Campus@123'); }}>
                  <span>{r}</span><span className="font-mono text-xs text-ink-soft">{em}</span>
                </button>
              ))}
            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
