import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { notify, audit } from '../lib/notify.js';
import { where, isDate } from '../lib/where.js';
import { sendCsv } from '../lib/csv.js';

const router = Router();
const VIEW = ['super_admin', 'campus_admin', 'hod', 'faculty', 'security', 'student'];
const STAFF_VIEW = ['super_admin', 'campus_admin', 'hod', 'faculty', 'security'];
const RECORD = ['security', 'campus_admin'];

const SELECT = `SELECT l.id, l.student_id, s.name AS student_name, s.roll_no, s.year, l.department_id, d.name AS department_name,
                       to_char(l.late_date,'YYYY-MM-DD') AS late_date, to_char(l.late_time,'HH24:MI') AS late_time, l.reason,
                       COALESCE(l.shift, s.shift) AS shift, l.gate_name, s.is_hosteller, l.id_card_status, l.collected_at, l.returned_at, r.name AS recorded_by_name
                  FROM latecomers l JOIN users s ON s.id = l.student_id
                  LEFT JOIN departments d ON d.id = l.department_id JOIN users r ON r.id = l.recorded_by`;

function scoped(req) {
  const w = where();
  const { role, id, department_id } = req.user;
  if (role === 'student') w.add('l.student_id = ?', id);
  else if (role === 'hod' || role === 'faculty') w.add('l.department_id = ?', department_id);
  const q = req.query;
  if (isDate(q.from)) w.add('l.late_date >= ?', q.from);
  if (isDate(q.to)) w.add('l.late_date <= ?', q.to);
  if (q.department_id && !['hod', 'faculty', 'student'].includes(role)) w.add('l.department_id = ?', Number(q.department_id));
  if (q.student_id && role !== 'student') w.add('l.student_id = ?', Number(q.student_id));
  if (['not_collected', 'collected', 'returned'].includes(q.id_card)) w.add('l.id_card_status = ?', q.id_card);
  if (['aided', 'shift_1', 'shift_2'].includes(q.shift)) w.add('COALESCE(l.shift, s.shift) = ?', q.shift);
  if (q.q && role !== 'student') w.add('(s.name ILIKE ? OR s.roll_no ILIKE ?)', `%${q.q}%`, `%${q.q}%`);
  return w;
}

router.get('/latecomers', allow(...VIEW), async (req, res) => {
  const w = scoped(req);
  const { rows } = await query(`${SELECT} ${w.clause} ORDER BY l.late_date DESC, l.late_time DESC, l.id DESC LIMIT 500`, w.params);
  res.json({ records: rows });
});

const recordSchema = z.object({
  student_id: z.coerce.number().int().positive('Choose a student'),
  late_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date'),
  late_time: z.string().regex(/^\d{2}:\d{2}$/, 'Enter a valid time'),
  reason: z.string().trim().max(300).optional().nullable(),
  id_card_collected: z.boolean().optional(),
  shift: z.enum(['aided', 'shift_1', 'shift_2']).optional(),
  gate_name: z.string().trim().max(40).default('Main Gate'),
});

router.post('/latecomers', allow(...RECORD), async (req, res) => {
  const d = parse(recordSchema, req.body);
  const { rows: s } = await query("SELECT id, name, department_id, shift FROM users WHERE id = $1 AND role = 'student' AND active", [d.student_id]);
  if (!s[0]) throw new HttpError(404, 'Student not found.', { student_id: 'Choose a student' });
  const status = d.id_card_collected ? 'collected' : 'not_collected';
  const { rows } = await query(
    `INSERT INTO latecomers (student_id, recorded_by, department_id, late_date, late_time, reason, id_card_status, collected_at, shift, gate_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7 = 'collected' THEN now() END, $8, $9) RETURNING id`,
    [d.student_id, req.user.id, s[0].department_id, d.late_date, d.late_time, d.reason || null, status, d.shift || (['aided','shift_1','shift_2'].includes(s[0].shift) ? s[0].shift : 'shift_1'), d.gate_name || 'Main Gate']
  );
  const { rows: c } = await query(
    `SELECT count(*) AS n FROM latecomers WHERE student_id = $1 AND late_date > (current_date - $2::int)`,
    [d.student_id, config.lateWindowDays]
  );
  const count = c[0].n;
  await notify([d.student_id], {
    title: 'Late arrival recorded',
    body: `Your late arrival on ${d.late_date} at ${d.late_time} was recorded.${d.id_card_collected ? ' Your ID card was collected.' : ''}`,
    link: '/latecomers',
  });
  const repeat = count >= config.lateThreshold;
  if (repeat) {
    const { rows: hods } = await query("SELECT id FROM users WHERE role = 'hod' AND department_id = $1 AND active", [s[0].department_id]);
    await notify(hods.map((h) => h.id), {
      title: 'Repeat latecomer',
      body: `${s[0].name} has arrived late ${count} times in the last ${config.lateWindowDays} days.`,
      link: '/latecomers?tab=repeat',
    });
  }
  audit(req.user.id, 'record_latecomer', 'latecomer', rows[0].id);
  res.status(201).json({ id: rows[0].id, late_count: count, repeat });
});

router.patch('/latecomers/:id/id-card', allow(...RECORD), async (req, res) => {
  const { status } = parse(z.object({ status: z.enum(['collected', 'returned']) }), req.body);
  const from = status === 'collected' ? 'not_collected' : 'collected';
  const { rows } = await query(
    `UPDATE latecomers SET id_card_status = $1,
            collected_at = CASE WHEN $1 = 'collected' THEN now() ELSE collected_at END,
            returned_at = CASE WHEN $1 = 'returned' THEN now() ELSE returned_at END
      WHERE id = $2 AND id_card_status = $3 RETURNING student_id`,
    [status, Number(req.params.id), from]
  );
  if (!rows[0]) throw new HttpError(409, status === 'returned' ? 'This ID card has not been collected, or is already returned.' : 'This ID card is already collected.');
  if (status === 'returned') await notify([rows[0].student_id], { title: 'ID card returned', body: 'Your ID card has been marked as returned.', link: '/latecomers' });
  res.json({ ok: true });
});

router.get('/latecomers/repeat', allow(...STAFF_VIEW), async (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || config.lateWindowDays, 1), 365);
  const min = Math.max(Number(req.query.min) || config.lateThreshold, 1);
  const w = where();
  w.add('l.late_date > (current_date - ?::int)', days);
  if (['hod', 'faculty'].includes(req.user.role)) w.add('l.department_id = ?', req.user.department_id);
  const { rows } = await query(
    `SELECT s.id AS student_id, s.name AS student_name, s.roll_no, d.name AS department_name,
            count(*) AS late_count, to_char(max(l.late_date),'YYYY-MM-DD') AS last_late,
            count(*) FILTER (WHERE l.id_card_status = 'collected') AS cards_pending
       FROM latecomers l JOIN users s ON s.id = l.student_id LEFT JOIN departments d ON d.id = l.department_id
      ${w.clause} GROUP BY s.id, s.name, s.roll_no, d.name
     HAVING count(*) >= $${w.params.length + 1} ORDER BY count(*) DESC, s.name LIMIT 200`,
    [...w.params, min]
  );
  res.json({ students: rows, days, min });
});

router.get('/latecomers/report.csv', allow(...STAFF_VIEW), async (req, res) => {
  const w = scoped(req);
  const { rows } = await query(`${SELECT} ${w.clause} ORDER BY l.late_date DESC, l.late_time DESC LIMIT 5000`, w.params);
  sendCsv(res, 'latecomers-report.csv', [
    { key: 'late_date', label: 'Date' }, { key: 'late_time', label: 'Time' }, { key: 'student_name', label: 'Student' },
    { key: 'roll_no', label: 'Roll no' }, { key: 'department_name', label: 'Department' }, { key: 'shift', label: 'Shift' }, { key: 'gate_name', label: 'Gate' }, { key: 'reason', label: 'Reason' },
    { key: 'id_card_status', label: 'ID card' }, { key: 'recorded_by_name', label: 'Recorded by' },
  ], rows);
});

export default router;
