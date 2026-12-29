import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, Keyboard, SwitchCamera } from 'lucide-react';

/** Camera QR scanner with a typed-code fallback (works on any device, including laptops without cameras). */
export default function QrScanner({ onCode, paused = false, placeholder = 'Paste or type the code' }) {
  const id = 'qr-' + useId().replace(/:/g, '');
  const scanner = useRef(null);
  const last = useRef({ code: '', at: 0 });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');
  const [cams, setCams] = useState([]);
  const [camIndex, setCamIndex] = useState(-1); // -1 = "any rear camera", then the device list
  const [manual, setManual] = useState('');
  const cb = useRef(onCode);
  cb.current = onCode;

  const stop = async () => {
    const s = scanner.current;
    scanner.current = null;
    if (s) { try { await s.stop(); s.clear(); } catch { /* already stopped */ } }
    setRunning(false);
    setHint('');
  };

  const explain = (e) => {
    const msg = String(e?.message || e);
    if (!window.isSecureContext) return 'The camera only works on https:// pages (or localhost). Open the secure address of the site. You can type the code below instead.';
    if (/NotAllowed|Permission|denied/i.test(msg)) return 'Camera permission is blocked. Tap the padlock next to the address, set Camera to Allow, reload the page and try again. Or type the code below.';
    if (/NotFound|no camera|Requested device not found/i.test(msg)) return 'No camera was found on this device. Type the code below instead.';
    if (/NotReadable|in use|Could not start video source|TrackStart/i.test(msg)) return 'The camera is being used by another app or tab (for example Meet, Zoom or Teams). Close it and try again.';
    return `Could not start the camera (${msg.slice(0, 90)}). Type the code below instead.`;
  };

  const begin = async (source) => {
    const s = new Html5Qrcode(id, { verbose: false });
    scanner.current = s;
    await s.start(
      source,
      { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1.3333 },
      (text) => {
        const now = Date.now();
        if (text === last.current.code && now - last.current.at < 4000) return; // ignore repeat reads of the same code
        last.current = { code: text, at: now };
        cb.current(text);
      },
      () => {}
    );
  };

  const start = async (index = -1) => {
    setError(''); setHint('');
    setRunning(true); // show the viewfinder first so the library can measure it
    await new Promise((r) => requestAnimationFrame(() => r()));
    try {
      let list = cams;
      if (!list.length) { try { list = await Html5Qrcode.getCameras(); setCams(list); } catch { list = []; } }
      try {
        await begin(index >= 0 && list[index] ? list[index].id : { facingMode: 'environment' });
      } catch (first) {
        // "environment" can fail on laptops: fall back to the first camera the browser lists
        if (index < 0 && list[0]) { await stop(); setRunning(true); await begin(list[0].id); setCamIndex(0); } else throw first;
      }
      setCamIndex(index);
      // A stream can open yet stay black (wrong camera, privacy shutter, camera busy elsewhere): tell the person.
      setTimeout(() => {
        const v = document.querySelector(`#${id} video`);
        if (scanner.current && v && (!v.videoWidth || v.readyState < 2)) setHint('The camera opened but shows no picture. Check the privacy shutter, close other apps using the camera, or press "Switch camera".');
      }, 3500);
    } catch (e) {
      scanner.current = null;
      setRunning(false);
      setError(explain(e));
    }
  };

  const next = async () => {
    const n = cams.length ? (camIndex + 1) % cams.length : 0;
    await stop();
    start(n);
  };

  useEffect(() => () => { stop(); }, []); // eslint-disable-line
  useEffect(() => { if (paused && running) scanner.current?.pause?.(true); else if (!paused && running) { try { scanner.current?.resume?.(); } catch { /* not paused */ } } }, [paused, running]);

  return (
    <div className="space-y-3">
      <div id={id} className={`qr-view overflow-hidden rounded bg-slate-900 ${running ? 'min-h-[260px]' : 'hidden'}`} />
      {!running && (
        <div className="grid place-items-center gap-2 rounded border border-dashed border-line bg-white py-8 text-center text-sm text-ink-soft">
          <Camera className="h-8 w-8 text-line" aria-hidden /> Point the camera at a QR code
        </div>
      )}
      {error && <p role="alert" className="rounded bg-bad-soft p-3 text-sm text-bad">{error}</p>}
      {hint && <p role="status" className="rounded bg-warn-soft p-3 text-sm text-warn">{hint}</p>}
      <div className="flex gap-2">
        <button type="button" className={`${running ? 'btn-secondary' : 'btn-primary'} flex-1`} onClick={running ? stop : () => start(-1)}>
          {running ? <><CameraOff className="h-4 w-4" aria-hidden /> Stop camera</> : <><Camera className="h-4 w-4" aria-hidden /> Start camera</>}
        </button>
        {running && cams.length > 1 && <button type="button" className="btn-secondary" onClick={next}><SwitchCamera className="h-4 w-4" aria-hidden /> Switch camera</button>}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { cb.current(manual.trim()); setManual(''); } }}>
        <label className="sr-only" htmlFor={id + '-m'}>Code</label>
        <input id={id + '-m'} className="input font-mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder={placeholder} autoComplete="off" />
        <button className="btn-secondary shrink-0" type="submit"><Keyboard className="h-4 w-4" aria-hidden /> Check</button>
      </form>
    </div>
  );
}
