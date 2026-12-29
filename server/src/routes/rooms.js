import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { where } from '../lib/where.js';
import { audit } from '../lib/notify.js';

const router = Router();
const MANAGE = ['super_admin', 'campus_admin'];
const TYPES = ['classroom', 'lab', 'seminar_hall', 'auditorium', 'library', 'sports', 'hostel'];
export const BLOCKS = ['IT Block', 'Aided Block', 'Evening Block', 'Autonomous Block', 'Garden Block', 'Golden Jubilee Block', 'Media Block', 'Main Auditorium', 'Indoor Stadium', 'Girls Hostel'];

/** Adds status = available | occupied (+ busy_until, busy_reason) for the moment `at`. */
async function withAvailability(rooms, at) {
  if (!rooms.length) return rooms;
  const ids = rooms.map((r) => r.id);
  const [{ rows: bk }, { rows: sc }] = await Promise.all([
    query(
      `SELECT room_id, purpose, end_at FROM bookings
        WHERE status = 'approved' AND room_id = ANY($1::int[]) AND start_at <= $2 AND end_at > $2`,
      [ids, at]
    ),
    query(
      `WITH t AS (SELECT ($2::timestamptz AT TIME ZONE $3) AS local),
            s AS (SELECT room_id, weekday, start_time, end_time, label FROM room_schedule
                  UNION ALL SELECT room_id, weekday, start_time, end_time, subject FROM timetable_slots WHERE room_id IS NOT NULL)
       SELECT s.room_id, s.label, to_char(s.end_time,'HH24:MI') AS until FROM s, t
        WHERE s.room_id = ANY($1::int[]) AND s.weekday = EXTRACT(DOW FROM t.local)
          AND s.start_time <= t.local::time AND s.end_time > t.local::time`,
      [ids, at, config.tz]
    ),
  ]);
  const bMap = new Map(bk.map((b) => [b.room_id, b]));
  const sMap = new Map(sc.map((s) => [s.room_id, s]));
  return rooms.map((r) => {
    const b = bMap.get(r.id);
    const s = sMap.get(r.id);
    if (b) return { ...r, status: 'occupied', busy_reason: b.purpose, busy_until: b.end_at, busy_kind: 'booking' };
    if (s) return { ...r, status: 'occupied', busy_reason: s.label, busy_until: s.until, busy_kind: 'class' };
    return { ...r, status: 'available' };
  });
}

router.get('/rooms', async (req, res) => {
  const w = where();
  w.add('r.active');
  const q = req.query;
  if (TYPES.includes(q.type)) w.add('r.type = ?', q.type);
  if (q.block) w.add('r.block = ?', String(q.block));
  if (q.min_capacity) w.add('r.capacity >= ?', Number(q.min_capacity) || 0);
  if (q.floor !== undefined && q.floor !== '') w.add('r.floor = ?', Number(q.floor));
  if (q.facilities) w.add('r.facilities @> ?::text[]', String(q.facilities).split(',').map((f) => f.trim()).filter(Boolean));
  if (q.q) w.add('(r.room_no ILIKE ? OR r.name ILIKE ? OR r.block ILIKE ?)', `%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
  const at = q.at ? new Date(q.at) : new Date();
  if (Number.isNaN(at.getTime())) throw new HttpError(400, 'Invalid date/time.');
  const { rows } = await query(`SELECT r.* FROM rooms r ${w.clause} ORDER BY r.block, r.floor, length(r.room_no), r.room_no`, w.params);
  let list = await withAvailability(rows, at.toISOString());
  if (q.available === 'true') list = list.filter((r) => r.status === 'available');
  res.json({ rooms: list, blocks: BLOCKS, at: at.toISOString() });
});

router.get('/rooms/:id', async (req, res) => {
  const { rows } = await query('SELECT * FROM rooms WHERE id = $1 AND active', [Number(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Room not found.');
  const [room] = await withAvailability(rows, new Date().toISOString());
  const { rows: upcoming } = await query(
    `SELECT b.id, b.purpose, b.start_at, b.end_at, u.name AS requester_name FROM bookings b JOIN users u ON u.id = b.requester_id
      WHERE b.room_id = $1 AND b.status = 'approved' AND b.end_at > now() AND b.start_at < now() + interval '14 days'
      ORDER BY b.start_at LIMIT 30`,
    [room.id]
  );
  const { rows: schedule } = await query(
    `SELECT weekday, to_char(start_time,'HH24:MI') AS start_time, to_char(end_time,'HH24:MI') AS end_time, label
       FROM room_schedule WHERE room_id = $1 ORDER BY weekday, start_time`,
    [room.id]
  );
  res.json({ room, upcoming, schedule });
});

const roomSchema = z.object({
  room_no: z.string().trim().min(1, 'Enter a room number').max(20),
  name: z.string().trim().min(2, 'Enter a room name').max(80),
  type: z.enum(TYPES),
  block: z.string().trim().min(2, 'Choose a block').max(80).default('Golden Jubilee Block'),
  floor: z.coerce.number().int().min(-2, 'Floor must be between -2 and 30').max(30, 'Floor must be between -2 and 30'),
  capacity: z.coerce.number().int().min(1, 'Capacity must be at least 1').max(5000),
  facilities: z.array(z.string().trim().min(1).max(30)).max(15).default([]),
  bookable: z.boolean().default(true),
});

router.post('/rooms', allow(...MANAGE), async (req, res) => {
  const r = parse(roomSchema, req.body);
  const { rows } = await query(
    'INSERT INTO rooms (room_no, name, type, block, floor, capacity, facilities, bookable) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [r.room_no, r.name, r.type, r.block, r.floor, r.capacity, r.facilities, r.bookable]
  );
  audit(req.user.id, 'create_room', 'room', rows[0].id);
  res.status(201).json({ room: rows[0] });
});

router.patch('/rooms/:id', allow(...MANAGE), async (req, res) => {
  const r = parse(roomSchema.partial(), req.body);
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(r)) { params.push(v); sets.push(`${k} = $${params.length}`); }
  if (!sets.length) throw new HttpError(400, 'Nothing to update.');
  params.push(Number(req.params.id));
  const { rows } = await query(`UPDATE rooms SET ${sets.join(', ')} WHERE id = $${params.length} AND active RETURNING *`, params);
  if (!rows[0]) throw new HttpError(404, 'Room not found.');
  audit(req.user.id, 'update_room', 'room', rows[0].id);
  res.json({ room: rows[0] });
});

router.delete('/rooms/:id', allow(...MANAGE), async (req, res) => {
  const { rows: fut } = await query(
    "SELECT count(*) AS n FROM bookings WHERE room_id = $1 AND status IN ('pending','approved') AND end_at > now()",
    [Number(req.params.id)]
  );
  if (fut[0].n > 0) throw new HttpError(409, 'This room has upcoming bookings. Cancel or move them first.');
  const { rowCount } = await query('UPDATE rooms SET active = FALSE WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Room not found.');
  audit(req.user.id, 'remove_room', 'room', Number(req.params.id));
  res.json({ ok: true });
});

export default router;
