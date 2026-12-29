import { Router } from 'express';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { notify, audit } from '../lib/notify.js';
import { checkFence } from '../lib/geo.js';
import { getFence } from './settings.js';
import { where } from '../lib/where.js';
import { sendCsv } from '../lib/csv.js';

const router = Router();
const APPROVERS = ['faculty', 'hod', 'campus_admin'];
const GATE = ['security', 'campus_admin'];
const QR_PREFIX = 'CAMPUSOPS:GP:';
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: config.tz, dateStyle: 'medium', timeStyle: 'short' });

// effective_status turns "approved but never used and past its return time" into 'expired'
// and "exited and past the expected return time" into 'overdue' without needing a background job.
const SELECT = `SELECT g.id, g.student_id, s.name AS student_name, s.roll_no, s.year, s.shift, s.is_hosteller, s.phone, s.department_id,
                       d.name AS department_name, s.mentor_id, m.name AS mentor_name, g.type, g.reason, g.out_at,
                       g.expected_return_at, g.status,
                       CASE WHEN g.status = 'approved' AND g.expected_return_at < now() THEN 'expired'
                            WHEN g.status = 'exited' AND g.expected_return_at < now() THEN 'overdue'
                            ELSE g.status END AS effective_status,
                       g.decision_note, g.decided_at, a.name AS approver_name,
                       g.exit_at, g.exit_geo_ok, g.return_at, g.return_geo_ok, g.created_at
                  FROM gate_passes g JOIN users s ON s.id = g.student_id
                  LEFT JOIN departments d ON d.id = s.department_id
                  LEFT JOIN users m ON m.id = s.mentor_id LEFT JOIN users a ON a.id = g.approver_id`;

const when = z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), 'Enter a valid date and time');
const applySchema = z.object({
  type: z.enum(['personal', 'on_duty']),
  reason: z.string().trim().min(5, 'Give a short reason (at least 5 characters)').max(300),
  out_at: when,
  expected_return_at: when,
  lat: z.number({ error: 'Location is required' }).min(-90).max(90),
  lng: z.number({ error: 'Location is required' }).min(-180).max(180),
});

router.post('/gatepasses', allow('student'), async (req, res) => {
  const d = parse(applySchema, req.body);
  const out = new Date(d.out_at), back = new Date(d.expected_return_at);
  if (back <= out) throw new HttpError(400, 'Return time must be after the exit time.', { expected_return_at: 'Must be after the exit time' });
  if (out.getTime() < Date.now() - 10 * 60 * 1000) throw new HttpError(400, 'Exit time is in the past.', { out_at: 'Choose a time from now onwards' });
  if (back - out > 7 * 24 * 3600 * 1000) throw new HttpError(400, 'A gate pass can cover at most 7 days.', { expected_return_at: 'Keep it within 7 days' });

  // Geo-fence: a student can only request an exit while physically on campus.
  const fence = await getFence();
  const g = checkFence(d.lat, d.lng, fence);
  if (!g.inside) {
    throw new HttpError(403, `You appear to be ${g.distance} m from the campus fence. Gate passes can only be requested from inside the campus.`, { location: 'Outside campus boundary' });
  }
  const { rows: open } = await query("SELECT id FROM gate_passes WHERE student_id = $1 AND status IN ('pending','approved','exited') AND NOT (status = 'approved' AND expected_return_at < now())", [req.user.id]);
  if (open[0]) throw new HttpError(409, 'You already have an open gate pass. Cancel it or finish it before requesting another.');

  const token = crypto.randomBytes(16).toString('hex');
  const { rows } = await query(
    `INSERT INTO gate_passes (student_id, type, reason, out_at, expected_return_at, qr_token, apply_lat, apply_lng)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [req.user.id, d.type, d.reason, d.out_at, d.expected_return_at, token, d.lat, d.lng]
  );
  const { rows: hods } = await query("SELECT id FROM users WHERE role = 'hod' AND department_id = $1 AND active", [req.user.department_id]);
  await notify([req.user.mentor_id, ...hods.map((h) => h.id)], {
    title: 'Gate pass awaiting approval',
    body: `${req.user.name} (${req.user.roll_no}) requested a ${d.type === 'on_duty' ? 'on-duty' : 'personal'} pass for ${fmt(d.out_at)}.`,
    link: '/gate-pass?tab=approvals',
  });
  audit(req.user.id, 'apply_gatepass', 'gate_pass', rows[0].id);
  res.status(201).json({ id: rows[0].id });
});

router.get('/gatepasses', async (req, res) => {
  const { role, id, department_id } = req.user;
  const w = where();
  if (role === 'student') w.add('g.student_id = ?', id);
  else if (role === 'faculty') w.add('s.mentor_id = ?', id);
  else if (role === 'hod') w.add('s.department_id = ?', department_id);
  else if (role === 'security') {
    w.add("(g.status = 'exited' OR (g.status = 'approved' AND g.out_at < now() + interval '1 day' AND g.expected_return_at > now() - interval '1 day'))");
  } else if (!['campus_admin', 'super_admin'].includes(role)) throw new HttpError(403, 'Your role does not use gate passes.');
  const q = req.query;
  if (['pending', 'approved', 'rejected', 'cancelled', 'exited', 'returned'].includes(q.status)) w.add('g.status = ?', q.status);
  if (q.outside === 'true') w.add("g.status = 'exited'");
  if (q.q && role !== 'student') w.add('(s.name ILIKE ? OR s.roll_no ILIKE ?)', `%${q.q}%`, `%${q.q}%`);
  const { rows } = await query(`${SELECT} ${w.clause} ORDER BY (g.status = 'pending') DESC, g.created_at DESC LIMIT 300`, w.params);
  res.json({ passes: rows });
});

router.get('/gatepasses/movements', allow('security', 'campus_admin', 'hod', 'super_admin'), async (req, res) => {
  // Full history of every exit and return. Nothing is ever deleted, so past records stay searchable.
  const w = where();
  w.add('(g.exit_at IS NOT NULL)');
  if (req.user.role === 'hod') w.add('s.department_id = ?', req.user.department_id);
  const q = req.query;
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) w.add('g.exit_at >= (?::date AT TIME ZONE ?)', q.from, config.tz);
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) w.add("g.exit_at < ((?::date + 1) AT TIME ZONE ?)", q.to, config.tz);
  if (q.q) w.add('(s.name ILIKE ? OR s.roll_no ILIKE ?)', `%${q.q}%`, `%${q.q}%`);
  if (q.status === 'outside') w.add("g.status = 'exited'");
  else if (q.status === 'returned') w.add("g.status = 'returned'");
  else if (q.status === 'late') w.add("(g.return_at > g.expected_return_at OR (g.status = 'exited' AND g.expected_return_at < now()))");
  else if (q.status === 'flagged') w.add('(g.exit_geo_ok = FALSE OR g.return_geo_ok = FALSE)');
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 500);
  const offset = Math.max(Number(q.offset) || 0, 0);
  const { rows: tot } = await query(`SELECT count(*) AS n FROM gate_passes g JOIN users s ON s.id = g.student_id ${w.clause}`, w.params);
  const csv = q.format === 'csv';
  const { rows } = await query(`${SELECT} ${w.clause} ORDER BY g.exit_at DESC LIMIT ${csv ? 5000 : limit} OFFSET ${csv ? 0 : offset}`, w.params);
  if (csv) {
    return sendCsv(res, 'movement-log.csv', [
      { key: 'student_name', label: 'Student' }, { key: 'roll_no', label: 'Roll no' }, { key: 'department_name', label: 'Department' }, { key: 'type', label: 'Type' },
      { key: 'reason', label: 'Reason' }, { key: 'exit_at', label: 'Exit' }, { key: 'expected_return_at', label: 'Expected return' }, { key: 'return_at', label: 'Returned' },
      { key: 'effective_status', label: 'Status' }, { key: 'exit_geo_ok', label: 'Exit inside fence' }, { key: 'return_geo_ok', label: 'Return inside fence' },
    ], rows);
  }
  res.json({ movements: rows, total: tot[0].n, limit, offset });
});

async function loadPass(token) {
  const clean = String(token || '').replace(QR_PREFIX, '').trim();
  if (!/^[a-f0-9]{32}$/.test(clean)) throw new HttpError(400, 'That is not a CampusOps gate pass code.');
  const { rows } = await query(`${SELECT} WHERE g.qr_token = $1`, [clean]);
  if (!rows[0]) throw new HttpError(404, 'No gate pass matches this code.');
  return rows[0];
}

// Security scans a QR (or types the code) and sees who the student is and whether the pass is valid.
router.get('/gatepasses/lookup/:token', allow(...GATE), async (req, res) => {
  const p = await loadPass(req.params.token);
  const now = Date.now();
  let verdict = { ok: false, action: null, message: '' };
  if (p.status === 'approved') {
    if (p.effective_status === 'expired') verdict.message = 'This pass has expired (return time already passed).';
    else if (new Date(p.out_at).getTime() - 30 * 60 * 1000 > now) verdict.message = `Too early. This pass is valid from ${fmt(new Date(new Date(p.out_at).getTime() - 30 * 60 * 1000))}.`;
    else verdict = { ok: true, action: 'exit', message: 'Valid pass. Student may leave.' };
  } else if (p.status === 'exited') verdict = { ok: true, action: 'return', message: p.effective_status === 'overdue' ? 'Student is returning after the expected time.' : 'Student is returning.' };
  else if (p.status === 'pending') verdict.message = 'This pass is still waiting for approval.';
  else verdict.message = `This pass is ${p.status}.`;
  res.json({ pass: p, verdict });
});

const decisionSchema = z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).optional() });

router.patch('/gatepasses/:id/decision', allow(...APPROVERS), async (req, res) => {
  const { decision, note } = parse(decisionSchema, req.body);
  if (decision === 'rejected' && !note) throw new HttpError(400, 'Add a reason for rejecting.', { note: 'Add a reason' });
  const { rows } = await query(`${SELECT} WHERE g.id = $1`, [Number(req.params.id)]);
  const p = rows[0];
  if (!p) throw new HttpError(404, 'Gate pass not found.');
  const { role, id, department_id } = req.user;
  const allowed = role === 'campus_admin' || (role === 'hod' && p.department_id === department_id) || (role === 'faculty' && p.mentor_id === id);
  if (!allowed) throw new HttpError(403, 'This student is not assigned to you.');
  if (p.status !== 'pending') throw new HttpError(409, `This request is already ${p.status}.`);
  await query('UPDATE gate_passes SET status = $1, approver_id = $2, decision_note = $3, decided_at = now() WHERE id = $4', [decision, id, note || null, p.id]);
  await notify([p.student_id], {
    title: `Gate pass ${decision}`,
    body: decision === 'approved' ? `Your pass for ${fmt(p.out_at)} is approved. Show your QR code at the gate.` : `Your pass was rejected. ${note || ''}`,
    link: '/gate-pass',
  });
  audit(id, `gatepass_${decision}`, 'gate_pass', p.id);
  res.json({ ok: true });
});

router.patch('/gatepasses/:id/cancel', allow('student'), async (req, res) => {
  const { rowCount } = await query(
    "UPDATE gate_passes SET status = 'cancelled' WHERE id = $1 AND student_id = $2 AND status IN ('pending','approved')",
    [Number(req.params.id), req.user.id]
  );
  if (!rowCount) throw new HttpError(409, 'This pass cannot be cancelled.');
  res.json({ ok: true });
});

// The student's own QR image (staff roles can also fetch it for support).
router.get('/gatepasses/:id/qr', async (req, res) => {
  const { rows } = await query('SELECT student_id, qr_token, status, expected_return_at FROM gate_passes WHERE id = $1', [Number(req.params.id)]);
  const p = rows[0];
  if (!p || (p.student_id !== req.user.id && !['campus_admin', 'security', 'super_admin'].includes(req.user.role))) throw new HttpError(404, 'Gate pass not found.');
  if (!['approved', 'exited'].includes(p.status)) throw new HttpError(409, 'A QR code is available once the pass is approved.');
  const dataUrl = await QRCode.toDataURL(QR_PREFIX + p.qr_token, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
  res.json({ dataUrl, code: p.qr_token });
});

const geoSchema = z.object({ lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() });

async function logMovement(req, kind) {
  const { lat, lng } = parse(geoSchema, req.body);
  const { rows: pr } = await query(`${SELECT} WHERE g.id = $1`, [Number(req.params.id)]);
  const p = pr[0];
  if (!p) throw new HttpError(404, 'Gate pass not found.');
  const fence = await getFence();
  const g = checkFence(lat, lng, fence);
  const geoOk = lat === undefined ? null : g.inside;
  if (kind === 'exit') {
    if (p.status !== 'approved') throw new HttpError(409, `Cannot log an exit: this pass is ${p.status}.`);
    if (p.effective_status === 'expired') throw new HttpError(409, 'This pass has expired.');
    if (new Date(p.out_at).getTime() - 30 * 60 * 1000 > Date.now()) throw new HttpError(409, 'This pass is not valid yet.');
    await query(
      `UPDATE gate_passes SET status = 'exited', exit_at = now(), exit_by = $1, exit_lat = $2, exit_lng = $3, exit_geo_ok = $4 WHERE id = $5 AND status = 'approved'`,
      [req.user.id, lat ?? null, lng ?? null, geoOk, p.id]
    );
    await notify([p.student_id], { title: 'Exit recorded', body: `You left campus at ${fmt(new Date())}. Expected back by ${fmt(p.expected_return_at)}.`, link: '/gate-pass' });
  } else {
    if (p.status !== 'exited') throw new HttpError(409, `Cannot log a return: this pass is ${p.status}.`);
    await query(
      `UPDATE gate_passes SET status = 'returned', return_at = now(), return_by = $1, return_lat = $2, return_lng = $3, return_geo_ok = $4 WHERE id = $5 AND status = 'exited'`,
      [req.user.id, lat ?? null, lng ?? null, geoOk, p.id]
    );
    const late = p.effective_status === 'overdue';
    await notify([p.student_id, late ? p.mentor_id : null], {
      title: late ? 'Late return recorded' : 'Return recorded',
      body: `${p.student_name} returned at ${fmt(new Date())}${late ? ' (after the expected time)' : ''}.`,
      link: '/gate-pass',
    });
  }
  audit(req.user.id, `gatepass_${kind}`, 'gate_pass', p.id, { geoOk });
  return { ok: true, geo_ok: geoOk, distance: g.distance };
}

router.post('/gatepasses/:id/exit', allow(...GATE), async (req, res) => res.json(await logMovement(req, 'exit')));
router.post('/gatepasses/:id/return', allow(...GATE), async (req, res) => res.json(await logMovement(req, 'return')));

export default router;

/** Background job: nudge once when a student is overdue. Called from index.js on a timer. */
export async function notifyOverdue() {
  const { rows } = await query(
    `UPDATE gate_passes g SET overdue_notified = TRUE
      WHERE g.status = 'exited' AND g.expected_return_at < now() AND NOT g.overdue_notified
      RETURNING g.id, g.student_id, g.expected_return_at,
                (SELECT mentor_id FROM users WHERE id = g.student_id) AS mentor_id,
                (SELECT name FROM users WHERE id = g.student_id) AS student_name`
  );
  for (const p of rows) {
    await notify([p.student_id, p.mentor_id], {
      title: 'Gate pass overdue',
      body: `${p.student_name} has not returned since ${fmt(p.expected_return_at)}.`,
      link: '/gate-pass',
    });
  }
  return rows.length;
}
