import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { audit } from '../lib/notify.js';

const router = Router();
const VIEW = ['student', 'faculty', 'hod', 'campus_admin', 'super_admin', 'event_coordinator'];
const MANAGE = ['hod', 'campus_admin', 'super_admin'];

const SELECT = `SELECT t.id, t.department_id, d.name AS department_name, t.shift, t.year, t.weekday,
                       to_char(t.start_time,'HH24:MI') AS start_time, to_char(t.end_time,'HH24:MI') AS end_time,
                       t.subject, t.faculty_id, f.name AS faculty_name, t.room_id, r.room_no, r.name AS room_name, r.block AS room_block
                  FROM timetable_slots t JOIN departments d ON d.id = t.department_id
                  LEFT JOIN users f ON f.id = t.faculty_id LEFT JOIN rooms r ON r.id = t.room_id`;

router.get('/timetable', allow(...VIEW), async (req, res) => {
  const { role, id, department_id, year } = req.user;
  let where = '';
  let params = [];
  if (role === 'student') { where = 'WHERE t.department_id = $1 AND t.year = $2 AND t.shift = $3'; params = [department_id, year, ['aided','shift_1','shift_2'].includes(req.user.shift) ? req.user.shift : 'shift_1']; }
  else if (req.query.mine === 'true') { where = 'WHERE t.faculty_id = $1'; params = [id]; }
  else {
    const dept = role === 'hod' || role === 'faculty' ? department_id : Number(req.query.department_id);
    const yr = Number(req.query.year);
    if (!dept || !yr) throw new HttpError(400, 'Choose a department and year.');
    const sh = ['aided', 'shift_1', 'shift_2'].includes(req.query.shift) ? req.query.shift : null;
    if (sh) { where = 'WHERE t.department_id = $1 AND t.year = $2 AND t.shift = $3'; params = [dept, yr, sh]; }
    else { where = 'WHERE t.department_id = $1 AND t.year = $2'; params = [dept, yr]; }
  }
  const { rows } = await query(`${SELECT} ${where} ORDER BY t.weekday, t.start_time`, params);
  res.json({ slots: rows });
});

const slotSchema = z.object({
  department_id: z.coerce.number().int().positive('Choose a department'),
  shift: z.enum(['aided', 'shift_1', 'shift_2']).default('shift_1'),
  year: z.coerce.number().int().min(1).max(6),
  weekday: z.coerce.number().int().min(1, 'Choose a day').max(6, 'Choose a day'),
  start_time: z.string().regex(/^\d{2}:\d{2}$/, 'Enter a start time'),
  end_time: z.string().regex(/^\d{2}:\d{2}$/, 'Enter an end time'),
  subject: z.string().trim().min(2, 'Enter the subject').max(80),
  faculty_id: z.coerce.number().int().positive().nullable().optional(),
  room_id: z.coerce.number().int().positive().nullable().optional(),
}).refine((s) => s.end_time > s.start_time, { message: 'End time must be after start time', path: ['end_time'] });

async function assertNoClash(s, excludeId = null) {
  const checks = [
    ['department_id = $1 AND shift = $2 AND year = $3', [s.department_id, s.shift, s.year], 'This class already has a period at that time.', 'start_time'],
    s.room_id && ['room_id = $1', [s.room_id], 'That room is already used by another class at that time.', 'room_id'],
    s.faculty_id && ['faculty_id = $1', [s.faculty_id], 'That teacher already has a period at that time.', 'faculty_id'],
  ].filter(Boolean);
  for (const [cond, vals, msg, field] of checks) {
    const n = vals.length;
    const { rows } = await query(
      `SELECT 1 FROM timetable_slots WHERE ${cond} AND weekday = $${n + 1} AND start_time < $${n + 3} AND end_time > $${n + 2} AND ($${n + 4}::int IS NULL OR id <> $${n + 4}) LIMIT 1`,
      [...vals, s.weekday, s.start_time, s.end_time, excludeId]
    );
    if (rows[0]) throw new HttpError(409, msg, { [field]: msg });
  }
}

async function validateRefs(s, user) {
  if (user.role === 'hod' && s.department_id !== user.department_id) throw new HttpError(403, 'HODs can only edit their own department timetable.');
  if (s.faculty_id) {
    const { rows } = await query("SELECT 1 FROM users WHERE id = $1 AND active AND role IN ('faculty','hod')", [s.faculty_id]);
    if (!rows[0]) throw new HttpError(400, 'Choose a faculty member.', { faculty_id: 'Choose a faculty member' });
  }
  if (s.room_id) {
    const { rows } = await query('SELECT 1 FROM rooms WHERE id = $1 AND active', [s.room_id]);
    if (!rows[0]) throw new HttpError(400, 'Choose a valid room.', { room_id: 'Choose a valid room' });
  }
}

router.post('/timetable', allow(...MANAGE), async (req, res) => {
  const s = parse(slotSchema, req.body);
  await validateRefs(s, req.user);
  await assertNoClash(s);
  const { rows } = await query(
    `INSERT INTO timetable_slots (department_id, shift, year, weekday, start_time, end_time, subject, faculty_id, room_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [s.department_id, s.shift, s.year, s.weekday, s.start_time, s.end_time, s.subject, s.faculty_id ?? null, s.room_id ?? null, req.user.id]
  );
  audit(req.user.id, 'create_timetable_slot', 'timetable', rows[0].id);
  res.status(201).json({ id: rows[0].id });
});

router.patch('/timetable/:id', allow(...MANAGE), async (req, res) => {
  const { rows: cur } = await query('SELECT * FROM timetable_slots WHERE id = $1', [Number(req.params.id)]);
  if (!cur[0]) throw new HttpError(404, 'Period not found.');
  const merged = { ...cur[0], start_time: cur[0].start_time.slice(0, 5), end_time: cur[0].end_time.slice(0, 5), ...req.body };
  const s = parse(slotSchema, merged);
  await validateRefs(s, req.user);
  if (req.user.role === 'hod' && cur[0].department_id !== req.user.department_id) throw new HttpError(403, 'HODs can only edit their own department timetable.');
  await assertNoClash(s, cur[0].id);
  await query(
    `UPDATE timetable_slots SET department_id=$1, shift=$2, year=$3, weekday=$4, start_time=$5, end_time=$6, subject=$7, faculty_id=$8, room_id=$9 WHERE id=$10`,
    [s.department_id, s.shift, s.year, s.weekday, s.start_time, s.end_time, s.subject, s.faculty_id ?? null, s.room_id ?? null, cur[0].id]
  );
  audit(req.user.id, 'update_timetable_slot', 'timetable', cur[0].id);
  res.json({ ok: true });
});

router.delete('/timetable/:id', allow(...MANAGE), async (req, res) => {
  const { rows } = await query('SELECT department_id FROM timetable_slots WHERE id = $1', [Number(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Period not found.');
  if (req.user.role === 'hod' && rows[0].department_id !== req.user.department_id) throw new HttpError(403, 'HODs can only edit their own department timetable.');
  await query('DELETE FROM timetable_slots WHERE id = $1', [Number(req.params.id)]);
  audit(req.user.id, 'delete_timetable_slot', 'timetable', Number(req.params.id));
  res.json({ ok: true });
});

export default router;
