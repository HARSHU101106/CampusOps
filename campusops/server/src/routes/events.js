import { Router } from 'express';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { config } from '../config.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { notify, approverIds, audit } from '../lib/notify.js';
import { findClash } from '../lib/booking.js';
import { where } from '../lib/where.js';
import { sendCsv } from '../lib/csv.js';

const router = Router();
const CREATORS = ['event_coordinator', 'faculty', 'hod', 'campus_admin'];
const APPROVERS = ['campus_admin', 'hod'];
const ADMINS = ['campus_admin', 'super_admin'];
const QR_PREFIX = 'CAMPUSOPS:EV:';
const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: config.tz, dateStyle: 'medium', timeStyle: 'short' });
const when = z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), 'Enter a valid date and time');

const SELECT = `SELECT e.id, e.title, e.description, e.category, e.organizer_id, o.name AS organizer_name, e.department_id,
                       d.name AS department_name, e.room_id, r.room_no, r.name AS room_name, e.start_at, e.end_at, e.capacity,
                       e.is_team, e.team_min, e.team_max, e.status, e.decision_note, e.booking_id, e.created_at,
                       CASE WHEN e.status = 'approved' AND e.end_at < now() THEN TRUE ELSE FALSE END AS ended,
                       (SELECT count(*) FROM event_registrations x WHERE x.event_id = e.id AND x.status = 'registered') AS registered_count,
                       (SELECT count(*) FROM event_registrations x WHERE x.event_id = e.id AND x.attended_at IS NOT NULL) AS attended_count
                  FROM events e JOIN users o ON o.id = e.organizer_id LEFT JOIN departments d ON d.id = e.department_id
                  LEFT JOIN rooms r ON r.id = e.room_id`;

const eventSchema = z.object({
  title: z.string().trim().min(3, 'Enter a title').max(120),
  description: z.string().trim().min(10, 'Describe the event (at least 10 characters)').max(2000),
  category: z.string().trim().min(2).max(40).default('general'),
  start_at: when,
  end_at: when,
  room_id: z.coerce.number().int().positive().nullable().optional(),
  capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1').max(10000),
  is_team: z.boolean().default(false),
  team_min: z.coerce.number().int().min(2).max(20).default(2),
  team_max: z.coerce.number().int().min(2).max(20).default(4),
}).refine((e) => new Date(e.end_at) > new Date(e.start_at), { message: 'End must be after start', path: ['end_at'] })
  .refine((e) => !e.is_team || e.team_max >= e.team_min, { message: 'Max team size must be at least the minimum', path: ['team_max'] });

async function getEvent(id, db) {
  const { rows } = await (db || { query }).query(`${SELECT} WHERE e.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Event not found.');
  return rows[0];
}

const isOrganizer = (req, e) => e.organizer_id === req.user.id;
const canManage = (req, e) =>
  isOrganizer(req, e) || ADMINS.includes(req.user.role) || (req.user.role === 'hod' && e.department_id === req.user.department_id);

// ---------- Listing ----------
router.get('/events', async (req, res) => {
  const scope = req.query.scope || 'browse';
  const w = where();
  if (scope === 'mine') {
    if (!CREATORS.includes(req.user.role)) throw new HttpError(403, 'Your role does not manage events.');
    w.add('e.organizer_id = ?', req.user.id);
  } else if (scope === 'approvals') {
    if (!APPROVERS.includes(req.user.role)) throw new HttpError(403, 'Your role does not approve events.');
    w.add("e.status <> 'draft'");
    if (req.user.role === 'hod') w.add('e.department_id = ?', req.user.department_id);
  } else if (scope === 'all') {
    if (!ADMINS.includes(req.user.role)) throw new HttpError(403, 'Your role cannot see all events.');
  } else {
    w.add("e.status = 'approved' AND e.end_at > now() - interval '30 days'");
  }
  if (['draft', 'pending', 'approved', 'rejected', 'cancelled'].includes(req.query.status)) w.add('e.status = ?', req.query.status);
  const { rows } = await query(`${SELECT} ${w.clause} ORDER BY (e.status = 'pending') DESC, e.start_at DESC LIMIT 300`, w.params);
  res.json({ events: rows });
});

router.get('/events/my/registrations', allow('student'), async (req, res) => {
  const { rows } = await query(
    `SELECT g.id AS registration_id, g.qr_token, g.status AS reg_status, g.attended_at, t.name AS team_name,
            e.id AS event_id, e.title, e.start_at, e.end_at, e.status AS event_status, r.name AS room_name,
            EXISTS (SELECT 1 FROM event_feedback f WHERE f.event_id = e.id AND f.user_id = g.user_id) AS feedback_given,
            (g.attended_at IS NOT NULL AND e.end_at < now()) AS certificate_ready
       FROM event_registrations g JOIN events e ON e.id = g.event_id LEFT JOIN teams t ON t.id = g.team_id
       LEFT JOIN rooms r ON r.id = e.room_id
      WHERE g.user_id = $1 AND g.status = 'registered' ORDER BY e.start_at DESC`,
    [req.user.id]
  );
  res.json({ registrations: rows });
});

router.get('/events/registrations/:regId/qr', allow('student'), async (req, res) => {
  const { rows } = await query('SELECT qr_token FROM event_registrations WHERE id = $1 AND user_id = $2 AND status = $3', [Number(req.params.regId), req.user.id, 'registered']);
  if (!rows[0]) throw new HttpError(404, 'Registration not found.');
  res.json({ dataUrl: await QRCode.toDataURL(QR_PREFIX + rows[0].qr_token, { margin: 1, width: 320, errorCorrectionLevel: 'M' }), code: rows[0].qr_token });
});

// Organiser scans a participant's QR to mark attendance.
router.post('/events/attendance/scan', allow('event_coordinator', 'faculty', 'hod', 'campus_admin'), async (req, res) => {
  const { token } = parse(z.object({ token: z.string().min(1, 'Scan or enter a code') }), req.body);
  const clean = token.replace(QR_PREFIX, '').trim();
  if (!/^[a-f0-9]{32}$/.test(clean)) throw new HttpError(400, 'That is not a CampusOps event code.');
  const { rows } = await query(
    `SELECT g.id, g.event_id, g.attended_at, g.status, u.name, u.roll_no, t.name AS team_name FROM event_registrations g
       JOIN users u ON u.id = g.user_id LEFT JOIN teams t ON t.id = g.team_id WHERE g.qr_token = $1`, [clean]);
  const reg = rows[0];
  if (!reg) throw new HttpError(404, 'No registration matches this code.');
  const e = await getEvent(reg.event_id);
  if (!canManage(req, e)) throw new HttpError(403, 'You are not an organiser of this event.');
  if (req.body.event_id && Number(req.body.event_id) !== e.id) throw new HttpError(409, `This code is for another event: ${e.title}.`);
  if (e.status !== 'approved') throw new HttpError(409, 'This event is not active.');
  if (reg.status !== 'registered') throw new HttpError(409, 'This registration was cancelled.');
  const now = Date.now();
  if (now < new Date(e.start_at).getTime() - 2 * 3600 * 1000) throw new HttpError(409, 'Check-in opens 2 hours before the event.');
  if (now > new Date(e.end_at).getTime() + 3600 * 1000) throw new HttpError(409, 'Check-in closed 1 hour after the event ended.');
  if (reg.attended_at) return res.json({ already: true, name: reg.name, roll_no: reg.roll_no, team_name: reg.team_name, event: e.title, attended_at: reg.attended_at });
  await query('UPDATE event_registrations SET attended_at = now() WHERE id = $1', [reg.id]);
  res.json({ already: false, name: reg.name, roll_no: reg.roll_no, team_name: reg.team_name, event: e.title });
});

router.get('/events/:id', async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  const visible = e.status === 'approved' || canManage(req, e);
  if (!visible) throw new HttpError(404, 'Event not found.');
  let mine = null;
  if (req.user.role === 'student') {
    const { rows } = await query(
      `SELECT g.id, g.status, g.attended_at, t.name AS team_name, t.leader_id FROM event_registrations g LEFT JOIN teams t ON t.id = g.team_id
        WHERE g.event_id = $1 AND g.user_id = $2`, [e.id, req.user.id]);
    mine = rows[0] && rows[0].status === 'registered' ? rows[0] : null;
  }
  res.json({ event: e, my_registration: mine, can_manage: canManage(req, e) });
});

// ---------- Create / edit / submit ----------
router.post('/events', allow(...CREATORS), async (req, res) => {
  const d = parse(eventSchema, req.body);
  if (new Date(d.start_at) < new Date()) throw new HttpError(400, 'The event must start in the future.', { start_at: 'Choose a future time' });
  const { rows } = await query(
    `INSERT INTO events (title, description, category, organizer_id, department_id, room_id, start_at, end_at, capacity, is_team, team_min, team_max)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [d.title, d.description, d.category, req.user.id, req.user.department_id, d.room_id ?? null, d.start_at, d.end_at, d.capacity, d.is_team, d.team_min, d.team_max]
  );
  audit(req.user.id, 'create_event', 'event', rows[0].id);
  res.status(201).json({ id: rows[0].id });
});

router.patch('/events/:id', allow(...CREATORS), async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (!isOrganizer(req, e)) throw new HttpError(403, 'Only the organiser can edit this event.');
  if (!['draft', 'rejected'].includes(e.status)) throw new HttpError(409, 'Only drafts and rejected events can be edited.');
  const d = parse(eventSchema, { ...e, ...req.body });
  await query(
    `UPDATE events SET title=$1, description=$2, category=$3, room_id=$4, start_at=$5, end_at=$6, capacity=$7, is_team=$8, team_min=$9, team_max=$10,
            status = 'draft', decision_note = NULL WHERE id = $11`,
    [d.title, d.description, d.category, d.room_id ?? null, d.start_at, d.end_at, d.capacity, d.is_team, d.team_min, d.team_max, e.id]
  );
  res.json({ ok: true });
});

router.post('/events/:id/submit', allow(...CREATORS), async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (!isOrganizer(req, e)) throw new HttpError(403, 'Only the organiser can submit this event.');
  if (!['draft', 'rejected'].includes(e.status)) throw new HttpError(409, `This event is already ${e.status}.`);
  if (new Date(e.start_at) < new Date()) throw new HttpError(409, 'The event start time has passed. Edit the dates first.');
  if (e.room_id) {
    const clash = await findClash(null, e.room_id, e.start_at, e.end_at);
    if (clash) throw new HttpError(409, `${e.room_name} is already booked from ${fmt(clash.start_at)} to ${fmt(clash.end_at)}. Choose another venue or time.`);
  }
  const auto = req.user.role === 'campus_admin';
  if (auto) await approveEvent(e, req.user.id, null);
  else {
    await query("UPDATE events SET status = 'pending', decision_note = NULL WHERE id = $1", [e.id]);
    const ids = (await approverIds(e.department_id)).filter((i) => i !== req.user.id);
    await notify(ids, { title: 'Event awaiting approval', body: `${req.user.name} submitted "${e.title}" for ${fmt(e.start_at)}.`, link: '/events?tab=approvals' });
  }
  audit(req.user.id, 'submit_event', 'event', e.id);
  res.json({ ok: true, status: auto ? 'approved' : 'pending' });
});

/** Approves an event and, if it has a venue, creates the approved booking in one transaction. */
async function approveEvent(e, approverId, note) {
  await tx(async (db) => {
    let bookingId = null;
    if (e.room_id) {
      await db.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [e.room_id]);
      const clash = await findClash(db, e.room_id, e.start_at, e.end_at);
      if (clash) throw new HttpError(409, `Cannot approve: ${e.room_name} is already booked from ${fmt(clash.start_at)} to ${fmt(clash.end_at)}.`);
      const { rows } = await db.query(
        `INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status, approver_id, decided_at, event_id)
         VALUES ($1,$2,$3,$4,$5,'approved',$6, now(), $7) RETURNING id`,
        [e.room_id, e.organizer_id, `Event: ${e.title}`, e.start_at, e.end_at, approverId, e.id]
      );
      bookingId = rows[0].id;
    }
    await db.query("UPDATE events SET status = 'approved', approver_id = $1, decision_note = $2, booking_id = $3 WHERE id = $4", [approverId, note, bookingId, e.id]);
  });
}

router.patch('/events/:id/decision', allow(...APPROVERS), async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).optional() }), req.body);
  if (decision === 'rejected' && !note) throw new HttpError(400, 'Add a reason for rejecting.', { note: 'Add a reason' });
  const e = await getEvent(Number(req.params.id));
  if (req.user.role === 'hod' && e.department_id !== req.user.department_id) throw new HttpError(403, 'This event is from another department.');
  if (e.organizer_id === req.user.id) throw new HttpError(403, 'You cannot approve your own event.');
  if (e.status !== 'pending') throw new HttpError(409, `This event is already ${e.status}.`);
  if (decision === 'approved') await approveEvent(e, req.user.id, note || null);
  else await query("UPDATE events SET status = 'rejected', approver_id = $1, decision_note = $2 WHERE id = $3", [req.user.id, note, e.id]);
  await notify([e.organizer_id], { title: `Event ${decision}`, body: `"${e.title}" was ${decision}.${note ? ' Note: ' + note : ''}`, link: '/events?tab=mine' });
  audit(req.user.id, `event_${decision}`, 'event', e.id);
  res.json({ ok: true });
});

router.post('/events/:id/cancel', allow(...CREATORS), async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (!canManage(req, e)) throw new HttpError(403, 'You cannot cancel this event.');
  if (['cancelled', 'rejected'].includes(e.status)) throw new HttpError(409, `This event is already ${e.status}.`);
  await tx(async (db) => {
    await db.query("UPDATE events SET status = 'cancelled' WHERE id = $1", [e.id]);
    if (e.booking_id) await db.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [e.booking_id]);
  });
  const { rows } = await query("SELECT user_id FROM event_registrations WHERE event_id = $1 AND status = 'registered'", [e.id]);
  await notify(rows.map((r) => r.user_id), { title: 'Event cancelled', body: `"${e.title}" has been cancelled.`, link: '/events' });
  audit(req.user.id, 'cancel_event', 'event', e.id);
  res.json({ ok: true });
});

// ---------- Registration ----------
const registerSchema = z.object({
  team_name: z.string().trim().min(2, 'Enter a team name').max(60).optional(),
  member_roll_nos: z.array(z.string().trim().min(1)).max(19).optional(),
});

router.post('/events/:id/register', allow('student'), async (req, res) => {
  const body = parse(registerSchema, req.body);
  const result = await tx(async (db) => {
    await db.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [Number(req.params.id)]); // serialise capacity checks
    const e = await getEvent(Number(req.params.id), db);
    if (e.status !== 'approved') throw new HttpError(409, 'Registration is not open for this event.');
    if (new Date(e.start_at) <= new Date()) throw new HttpError(409, 'Registration closed: the event has started.');

    let people = [req.user]; // leader first
    let teamId = null;
    if (e.is_team) {
      if (!body.team_name) throw new HttpError(400, 'Enter a team name.', { team_name: 'Enter a team name' });
      const rolls = [...new Set((body.member_roll_nos || []).map((r) => r.toUpperCase()))].filter((r) => r !== (req.user.roll_no || '').toUpperCase());
      const size = rolls.length + 1;
      if (size < e.team_min || size > e.team_max) throw new HttpError(400, `Teams need ${e.team_min} to ${e.team_max} members (you entered ${size}).`, { member_roll_nos: `Teams need ${e.team_min}-${e.team_max} members including you` });
      const { rows: found } = await db.query("SELECT id, name, roll_no FROM users WHERE role = 'student' AND active AND upper(roll_no) = ANY($1::text[])", [rolls]);
      const missing = rolls.filter((r) => !found.some((f) => f.roll_no.toUpperCase() === r));
      if (missing.length) throw new HttpError(400, `No student found with roll number: ${missing.join(', ')}.`, { member_roll_nos: `Unknown roll number: ${missing.join(', ')}` });
      people = [req.user, ...found];
    } else if (body.member_roll_nos?.length) {
      throw new HttpError(400, 'This is an individual event.');
    }
    const { rows: dup } = await db.query("SELECT u.name FROM event_registrations g JOIN users u ON u.id = g.user_id WHERE g.event_id = $1 AND g.status = 'registered' AND g.user_id = ANY($2::int[])", [e.id, people.map((p) => p.id)]);
    if (dup.length) throw new HttpError(409, `Already registered: ${dup.map((d) => d.name).join(', ')}.`);
    if (Number(e.registered_count) + people.length > e.capacity) throw new HttpError(409, 'Not enough seats left for this registration.');

    if (e.is_team) {
      const { rows } = await db.query('INSERT INTO teams (event_id, name, leader_id) VALUES ($1,$2,$3) RETURNING id', [e.id, body.team_name, req.user.id]);
      teamId = rows[0].id;
    }
    for (const p of people) {
      // a previously cancelled row is reused so the (event, user) uniqueness stays intact
      await db.query(
        `INSERT INTO event_registrations (event_id, user_id, team_id, qr_token) VALUES ($1,$2,$3,$4)
         ON CONFLICT (event_id, user_id) DO UPDATE SET status = 'registered', team_id = EXCLUDED.team_id, qr_token = EXCLUDED.qr_token, attended_at = NULL, created_at = now()`,
        [e.id, p.id, teamId, crypto.randomBytes(16).toString('hex')]
      );
    }
    return { e, people };
  });
  await notify(result.people.map((p) => p.id), { title: 'Registered', body: `You are registered for "${result.e.title}" on ${fmt(result.e.start_at)}. Your entry QR is in My registrations.`, link: '/events?tab=registrations' });
  audit(req.user.id, 'register_event', 'event', result.e.id);
  res.status(201).json({ ok: true, registered: result.people.length });
});

router.delete('/events/:id/register', allow('student'), async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (new Date(e.start_at) <= new Date()) throw new HttpError(409, 'The event has started, so registration cannot be cancelled.');
  const { rows } = await query('SELECT id, team_id FROM event_registrations WHERE event_id = $1 AND user_id = $2 AND status = $3', [e.id, req.user.id, 'registered']);
  if (!rows[0]) throw new HttpError(404, 'You are not registered for this event.');
  if (rows[0].team_id) {
    const { rows: t } = await query('SELECT leader_id FROM teams WHERE id = $1', [rows[0].team_id]);
    if (t[0] && t[0].leader_id !== req.user.id) throw new HttpError(403, 'Only the team leader can cancel a team registration.');
    await query("UPDATE event_registrations SET status = 'cancelled' WHERE team_id = $1", [rows[0].team_id]);
  } else {
    await query("UPDATE event_registrations SET status = 'cancelled' WHERE id = $1", [rows[0].id]);
  }
  res.json({ ok: true });
});

router.get('/events/:id/registrations', async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (!canManage(req, e)) throw new HttpError(403, 'Only organisers can see participants.');
  const { rows } = await query(
    `SELECT g.id, u.name, u.roll_no, u.year, d.name AS department_name, t.name AS team_name, (t.leader_id = u.id) AS is_leader,
            g.created_at, g.attended_at, (c.id IS NOT NULL) AS certificate_issued
       FROM event_registrations g JOIN users u ON u.id = g.user_id LEFT JOIN departments d ON d.id = u.department_id
       LEFT JOIN teams t ON t.id = g.team_id LEFT JOIN certificates c ON c.registration_id = g.id
      WHERE g.event_id = $1 AND g.status = 'registered' ORDER BY t.name NULLS FIRST, u.name`, [e.id]);
  if (req.query.format === 'csv') {
    return sendCsv(res, `event-${e.id}-participants.csv`, [
      { key: 'name', label: 'Name' }, { key: 'roll_no', label: 'Roll no' }, { key: 'department_name', label: 'Department' },
      { key: 'team_name', label: 'Team' }, { key: 'attended_at', label: 'Attended at' },
    ], rows);
  }
  res.json({ event: e, participants: rows });
});

// ---------- Feedback & certificates ----------
router.post('/events/:id/feedback', allow('student'), async (req, res) => {
  const { rating, comment } = parse(z.object({ rating: z.coerce.number().int().min(1, 'Choose a rating').max(5, 'Choose a rating'), comment: z.string().trim().max(500).optional() }), req.body);
  const e = await getEvent(Number(req.params.id));
  const { rows } = await query('SELECT attended_at FROM event_registrations WHERE event_id = $1 AND user_id = $2 AND status = $3', [e.id, req.user.id, 'registered']);
  if (!rows[0]?.attended_at) throw new HttpError(403, 'Feedback is open to participants who attended the event.');
  await query(
    `INSERT INTO event_feedback (event_id, user_id, rating, comment) VALUES ($1,$2,$3,$4)
     ON CONFLICT (event_id, user_id) DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment`,
    [e.id, req.user.id, rating, comment || null]
  );
  res.json({ ok: true });
});

router.get('/events/:id/feedback', async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  if (!canManage(req, e)) throw new HttpError(403, 'Only organisers can see feedback.');
  const { rows: s } = await query('SELECT count(*) AS n, round(avg(rating)::numeric, 2)::float AS avg FROM event_feedback WHERE event_id = $1', [e.id]);
  const { rows: dist } = await query('SELECT rating, count(*) AS n FROM event_feedback WHERE event_id = $1 GROUP BY rating ORDER BY rating', [e.id]);
  const { rows: comments } = await query('SELECT rating, comment, created_at FROM event_feedback WHERE event_id = $1 AND comment IS NOT NULL ORDER BY created_at DESC LIMIT 100', [e.id]);
  res.json({ count: s[0].n, average: s[0].avg, distribution: dist, comments });
});

router.get('/events/:id/certificate', async (req, res) => {
  const e = await getEvent(Number(req.params.id));
  let regId = null;
  if (req.user.role === 'student') {
    const { rows } = await query('SELECT id FROM event_registrations WHERE event_id = $1 AND user_id = $2 AND status = $3', [e.id, req.user.id, 'registered']);
    regId = rows[0]?.id;
  } else {
    if (!canManage(req, e)) throw new HttpError(403, 'Only organisers can issue certificates.');
    regId = Number(req.query.reg) || null;
  }
  if (!regId) throw new HttpError(404, 'Registration not found.');
  const { rows } = await query(
    `SELECT g.id, g.attended_at, u.name, u.roll_no, t.name AS team_name FROM event_registrations g JOIN users u ON u.id = g.user_id
       LEFT JOIN teams t ON t.id = g.team_id WHERE g.id = $1 AND g.event_id = $2 AND g.status = 'registered'`, [regId, e.id]);
  const reg = rows[0];
  if (!reg) throw new HttpError(404, 'Registration not found.');
  if (!reg.attended_at) throw new HttpError(403, 'Certificates are issued to participants who attended.');
  if (new Date(e.end_at) > new Date()) throw new HttpError(409, 'Certificates are available after the event ends.');

  const code = `CERT-${e.id}-${reg.id}-${crypto.createHash('sha256').update(`${e.id}:${reg.id}:${config.jwtSecret}`).digest('hex').slice(0, 6).toUpperCase()}`;
  await query('INSERT INTO certificates (registration_id, code) VALUES ($1,$2) ON CONFLICT (registration_id) DO NOTHING', [reg.id, code]);

  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="certificate-${reg.roll_no || reg.id}.pdf"`);
  doc.pipe(res);
  const W = doc.page.width, H = doc.page.height, navy = '#1E3A5F', teal = '#0D9488';
  doc.rect(0, 0, W, H).fill('#FFFFFF');
  doc.lineWidth(6).strokeColor(navy).rect(28, 28, W - 56, H - 56).stroke();
  doc.lineWidth(1.5).strokeColor(teal).rect(40, 40, W - 80, H - 80).stroke();
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(14).text(config.campusName, 0, 82, { align: 'center' });
  doc.font('Helvetica-Bold').fontSize(40).text('Certificate of Participation', 0, 118, { align: 'center' });
  doc.fillColor('#475569').font('Helvetica').fontSize(15).text('This certificate is proudly presented to', 0, 190, { align: 'center' });
  doc.fillColor(teal).font('Helvetica-Bold').fontSize(34).text(reg.name, 60, 222, { align: 'center', width: W - 120 });
  doc.fillColor('#475569').font('Helvetica').fontSize(15)
    .text(`${reg.roll_no ? 'Roll no. ' + reg.roll_no + '  |  ' : ''}for participating${reg.team_name ? ' with team "' + reg.team_name + '"' : ''} in`, 0, 282, { align: 'center' });
  doc.fillColor(navy).font('Helvetica-Bold').fontSize(24).text(e.title, 80, 312, { align: 'center', width: W - 160 });
  doc.fillColor('#475569').font('Helvetica').fontSize(13)
    .text(`held on ${new Date(e.start_at).toLocaleDateString('en-IN', { timeZone: config.tz, dateStyle: 'long' })}`, 0, 360, { align: 'center' });
  doc.fontSize(11).fillColor('#64748B').text(`Organised by ${e.organizer_name}${e.department_name ? ', ' + e.department_name : ''}`, 0, 384, { align: 'center' });
  doc.fontSize(10).text(`Certificate ID: ${code}`, 0, H - 84, { align: 'center' });
  doc.end();
});

export default router;
