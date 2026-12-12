import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, Keyboard } from 'lucide-react';

/** Camera QR scanner with a typed-code fallback (works on any device, including laptops without cameras). */
export default function QrScanner({ onCode, paused = false, placeholder = 'Paste or type the code' }) {
  const id = 'qr-' + useId().replace(/:/g, '');
  const scanner = useRef(null);
  const last = useRef({ code: '', at: 0 });
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [manual, setManual] = useState('');
  const cb = useRef(onCode);
  cb.current = onCode;

  const stop = async () => {
    const s = scanner.current;
    scanner.current = null;
    if (s) {
      try { await s.stop(); } catch { /* already stopped */ }
      try { s.clear(); } catch { /* already cleared */ }
    }
    setRunning(false);
  };

  const start = async () => {
    if (scanner.current) return;
    setError('');
    setStarting(true);
    const s = new Html5Qrcode(id);
    scanner.current = s;
    try {
      await s.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (text) => {
          const now = Date.now();
          if (text === last.current.code && now - last.current.at < 4000) return; // ignore repeat reads of the same code
          last.current = { code: text, at: now };
          cb.current(text);
        },
        () => {}
      );
      setRunning(true);
    } catch (e) {
      if (scanner.current === s) scanner.current = null;
      try { s.clear(); } catch { /* scanner did not finish starting */ }
      setError(/permission|denied|NotAllowed/i.test(String(e)) ? 'Camera permission was denied. Allow camera access, or type the code below.' : 'Could not start the camera. Type the code below instead.');
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => () => { stop(); }, []); // eslint-disable-line
  useEffect(() => { if (paused && running) scanner.current?.pause?.(true); else if (!paused && running) { try { scanner.current?.resume?.(); } catch { /* not paused */ } } }, [paused, running]);

  return (
    <div className="space-y-3">
      <div className="relative min-h-[260px] overflow-hidden rounded bg-slate-900">
        <div id={id} className="min-h-[260px]" />
        {!running && <div className="absolute inset-0 z-10 grid place-items-center gap-2 border border-dashed border-line bg-white py-8 text-center text-sm text-ink-soft">
          <Camera className="h-8 w-8 text-line" aria-hidden /> {starting ? 'Starting camera…' : 'Point the camera at a QR code'}
        </div>}
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <button type="button" disabled={starting} className={running ? 'btn-secondary w-full' : 'btn-primary w-full'} onClick={running ? stop : start}>
        {running ? <><CameraOff className="h-4 w-4" aria-hidden /> Stop camera</> : <><Camera className="h-4 w-4" aria-hidden /> {starting ? 'Starting camera…' : 'Start camera'}</>}
      </button>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { cb.current(manual.trim()); setManual(''); } }}>
        <label className="sr-only" htmlFor={id + '-m'}>Code</label>
        <input id={id + '-m'} className="input font-mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder={placeholder} autoComplete="off" />
        <button className="btn-secondary shrink-0" type="submit"><Keyboard className="h-4 w-4" aria-hidden /> Check</button>
      </form>
    </div>
  );
}
