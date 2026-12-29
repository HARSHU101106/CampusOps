import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { notify, approverIds, audit } from '../lib/notify.js';
import { findClash } from '../lib/booking.js';
import { where } from '../lib/where.js';
import { config } from '../config.js';

const router = Router();
const REQUESTERS = ['faculty', 'hod', 'event_coordinator', 'campus_admin'];
const APPROVERS = ['campus_admin', 'hod'];
const VIEWERS = ['super_admin', 'campus_admin', 'hod', 'faculty', 'event_coordinator', 'security'];

const SELECT = `SELECT b.id, b.room_id, r.room_no, r.name AS room_name, r.block AS room_block, r.capacity, b.requester_id, u.name AS requester_name,
                       u.department_id, d.name AS department_name, b.purpose, b.start_at, b.end_at, b.status,
                       b.approver_id, a.name AS approver_name, b.decision_note, b.decided_at, b.event_id, b.created_at
                  FROM bookings b JOIN rooms r ON r.id = b.room_id JOIN users u ON u.id = b.requester_id
                  LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users a ON a.id = b.approver_id`;

const fmt = (d) => new Date(d).toLocaleString('en-IN', { timeZone: config.tz, dateStyle: 'medium', timeStyle: 'short' });
const when = z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), 'Enter a valid date and time');

const createSchema = z.object({
  room_id: z.coerce.number().int().positive('Choose a hall or room'),
  purpose: z.string().trim().min(3, 'Describe the purpose').max(200),
  start_at: when,
  end_at: when,
});

function checkWindow(start, end, allowPast = false) {
  const s = new Date(start), e = new Date(end);
  if (e <= s) throw new HttpError(400, 'End time must be after start time.', { end_at: 'End time must be after start time' });
  if (!allowPast && s.getTime() < Date.now() - 5 * 60 * 1000) throw new HttpError(400, 'Start time is in the past.', { start_at: 'Choose a future time' });
  if (e - s > 12 * 3600 * 1000) throw new HttpError(400, 'A booking can be at most 12 hours.', { end_at: 'Keep it within 12 hours' });
}

router.get('/bookings/availability', allow(...VIEWERS), async (req, res) => {
  const { room_id, start_at, end_at } = parse(createSchema.pick({ room_id: true, start_at: true, end_at: true }), req.query);
  checkWindow(start_at, end_at, true);
  const clash = await findClash(null, room_id, start_at, end_at);
  res.json({ available: !clash, clash });
});

router.get('/bookings/calendar', allow(...VIEWERS), async (req, res) => {
  const roomId = Number(req.query.room_id);
  const date = String(req.query.date || '');
  if (!roomId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'Choose a room and a date.');
  const { rows } = await query(
    `${SELECT} WHERE b.room_id = $1 AND b.status IN ('approved','pending')
       AND b.start_at < ($2::date + 1)::timestamptz AND b.end_at > $2::date::timestamptz ORDER BY b.start_at`,
    [roomId, date]
  );
  res.json({ bookings: rows });
});

router.get('/bookings', allow(...VIEWERS), async (req, res) => {
  const scope = req.query.scope || 'mine';
  const w = where();
  if (scope === 'approvals') {
    if (!APPROVERS.includes(req.user.role)) throw new HttpError(403, 'Your role does not approve bookings.');
    if (req.user.role === 'hod') w.add('u.department_id = ?', req.user.department_id);
  } else if (scope === 'all') {
    if (!['campus_admin', 'super_admin', 'security'].includes(req.user.role)) throw new HttpError(403, 'Your role cannot see all bookings.');
  } else {
    w.add('b.requester_id = ?', req.user.id);
  }
  if (['pending', 'approved', 'rejected', 'cancelled'].includes(req.query.status)) w.add('b.status = ?', req.query.status);
  if (req.query.upcoming === 'true') w.add("b.end_at > now() AND b.status IN ('approved','pending')");
  const { rows } = await query(`${SELECT} ${w.clause} ORDER BY (b.status = 'pending') DESC, b.start_at DESC LIMIT 300`, w.params);
  res.json({ bookings: rows });
});

router.post('/bookings', allow(...REQUESTERS), async (req, res) => {
  const d = parse(createSchema, req.body);
  checkWindow(d.start_at, d.end_at);
  const { rows: rm } = await query('SELECT id, name, bookable FROM rooms WHERE id = $1 AND active', [d.room_id]);
  if (!rm[0]) throw new HttpError(404, 'Room not found.', { room_id: 'Choose a hall or room' });
  if (!rm[0].bookable) throw new HttpError(400, 'This room cannot be booked online.', { room_id: 'This room is not bookable' });
  const clash = await findClash(null, d.room_id, d.start_at, d.end_at);
  if (clash) throw new HttpError(409, `${rm[0].name} is already booked from ${fmt(clash.start_at)} to ${fmt(clash.end_at)}.`);
  const autoApprove = req.user.role === 'campus_admin';
  const { rows } = await query(
    `INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status, approver_id, decided_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $6 = 'approved' THEN now() END) RETURNING id, status`,
    [d.room_id, req.user.id, d.purpose, d.start_at, d.end_at, autoApprove ? 'approved' : 'pending', autoApprove ? req.user.id : null]
  );
  if (!autoApprove) {
    const ids = (await approverIds(req.user.department_id)).filter((i) => i !== req.user.id);
    await notify(ids, { title: 'Hall booking awaiting approval', body: `${req.user.name} requested ${rm[0].name} on ${fmt(d.start_at)}.`, link: '/bookings?tab=approvals' });
  }
  audit(req.user.id, 'create_booking', 'booking', rows[0].id);
  res.status(201).json(rows[0]);
});

router.patch('/bookings/:id/decision', allow(...APPROVERS), async (req, res) => {
  const { decision, note } = parse(
    z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(300).optional() }),
    req.body
  );
  if (decision === 'rejected' && !note) throw new HttpError(400, 'Add a reason for rejecting.', { note: 'Add a reason' });
  const result = await tx(async (db) => {
    const { rows } = await db.query(
      `SELECT b.*, u.department_id AS req_dept, r.name AS room_name FROM bookings b
         JOIN users u ON u.id = b.requester_id JOIN rooms r ON r.id = b.room_id WHERE b.id = $1 FOR UPDATE OF b`,
      [Number(req.params.id)]
    );
    const b = rows[0];
    if (!b) throw new HttpError(404, 'Booking not found.');
    if (req.user.role === 'hod' && b.req_dept !== req.user.department_id) throw new HttpError(403, 'This request is from another department.');
    if (b.requester_id === req.user.id) throw new HttpError(403, 'You cannot approve your own request.');
    if (b.status !== 'pending') throw new HttpError(409, `This request is already ${b.status}.`);
    if (decision === 'approved') {
      await db.query('SELECT id FROM rooms WHERE id = $1 FOR UPDATE', [b.room_id]); // serialise approvals per room
      const clash = await findClash(db, b.room_id, b.start_at, b.end_at, b.id);
      if (clash) throw new HttpError(409, `Cannot approve: ${b.room_name} is already booked from ${fmt(clash.start_at)} to ${fmt(clash.end_at)}.`);
    }
    await db.query('UPDATE bookings SET status = $1, approver_id = $2, decision_note = $3, decided_at = now() WHERE id = $4', [decision, req.user.id, note || null, b.id]);
    return b;
  });
  await notify([result.requester_id], {
    title: `Booking ${decision}`,
    body: `${result.room_name} on ${fmt(result.start_at)} was ${decision}.${note ? ' Note: ' + note : ''}`,
    link: '/bookings',
  });
  audit(req.user.id, `booking_${decision}`, 'booking', result.id);
  res.json({ ok: true });
});

router.patch('/bookings/:id/cancel', allow(...REQUESTERS), async (req, res) => {
  const { rows } = await query(
    `SELECT b.*, r.name AS room_name FROM bookings b JOIN rooms r ON r.id = b.room_id WHERE b.id = $1`, [Number(req.params.id)]);
  const b = rows[0];
  if (!b || (b.requester_id !== req.user.id && req.user.role !== 'campus_admin')) throw new HttpError(404, 'Booking not found.');
  if (b.event_id) throw new HttpError(409, 'This booking belongs to an event. Cancel the event instead.');
  if (!['pending', 'approved'].includes(b.status)) throw new HttpError(409, `This booking is already ${b.status}.`);
  if (new Date(b.start_at) <= new Date()) throw new HttpError(409, 'This booking has already started.');
  await query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [b.id]);
  if (b.requester_id !== req.user.id) await notify([b.requester_id], { title: 'Booking cancelled', body: `${b.room_name} on ${fmt(b.start_at)} was cancelled by an administrator.`, link: '/bookings' });
  else if (b.status === 'approved') await notify((await approverIds(req.user.department_id)).filter((i) => i !== req.user.id), { title: 'Booking cancelled', body: `${req.user.name} cancelled ${b.room_name} on ${fmt(b.start_at)}.`, link: '/bookings' });
  audit(req.user.id, 'cancel_booking', 'booking', b.id);
  res.json({ ok: true });
});

export default router;
