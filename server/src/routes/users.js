import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { audit } from '../lib/notify.js';

export const ROLES = ['super_admin', 'campus_admin', 'hod', 'faculty', 'student', 'security', 'maintenance', 'event_coordinator'];
const router = Router();

const COLS = `u.id, u.name, u.email, u.role, u.department_id, d.name AS department_name, u.roll_no, u.year,
              u.mentor_id, m.name AS mentor_name, u.phone, u.shift, u.is_hosteller, u.active, u.created_at`;
const FROM = `FROM users u LEFT JOIN departments d ON d.id = u.department_id LEFT JOIN users m ON m.id = u.mentor_id`;

router.get('/departments', async (_req, res) => {
  const { rows } = await query('SELECT * FROM departments ORDER BY kind, name');
  res.json({ departments: rows });
});

router.post('/departments', allow('super_admin'), async (req, res) => {
  const d = parse(
    z.object({
      name: z.string().trim().min(2, 'Enter a department name'),
      code: z.string().trim().min(2, 'Enter a short code').max(10).toUpperCase(),
      kind: z.enum(['academic', 'service']),
      shift: z.enum(['aided', 'shift_1', 'shift_2', 'all']).default('all'),
    }),
    req.body
  );
  const { rows } = await query('INSERT INTO departments (name, code, kind, shift) VALUES ($1,$2,$3,$4) RETURNING *', [d.name, d.code, d.kind, d.shift]);
  res.status(201).json({ department: rows[0] });
});

router.get('/users', allow('super_admin', 'campus_admin', 'hod'), async (req, res) => {
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (req.user.role === 'hod') add('u.department_id = ?', req.user.department_id);
  else if (req.query.department_id) add('u.department_id = ?', Number(req.query.department_id));
  if (req.query.role && ROLES.includes(req.query.role)) add('u.role = ?', req.query.role);
  if (req.query.q) {
    params.push(`%${req.query.q}%`);
    where.push(`(u.name ILIKE $${params.length} OR u.email ILIKE $${params.length} OR u.roll_no ILIKE $${params.length})`);
  }
  const sql = where.join(' AND ');
  const { rows } = await query(`SELECT ${COLS} ${FROM} ${sql ? 'WHERE ' + sql : ''} ORDER BY u.role, u.name LIMIT 500`, params);
  res.json({ users: rows });
});

// Student search used by security, faculty, HODs and admins when picking a student.
router.get('/users/students', allow('super_admin', 'campus_admin', 'hod', 'faculty', 'security', 'event_coordinator'), async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ students: [] });
  const { rows } = await query(
    `SELECT u.id, u.name, u.roll_no, u.year, u.shift, u.is_hosteller, u.department_id, d.name AS department_name
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.role = 'student' AND u.active AND (u.name ILIKE $1 OR u.roll_no ILIKE $1)
      ORDER BY u.name LIMIT 15`,
    [`%${q}%`]
  );
  res.json({ students: rows });
});

const userSchema = z.object({
  name: z.string().trim().min(2, 'Enter a full name'),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
  role: z.enum(ROLES),
  department_id: z.coerce.number().int().positive().nullable().optional(),
  roll_no: z.string().trim().min(1).nullable().optional().or(z.literal('').transform(() => null)),
  year: z.coerce.number().int().min(1).max(6).nullable().optional(),
  mentor_id: z.coerce.number().int().positive().nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  shift: z.enum(['aided', 'shift_1', 'shift_2', 'all']).default('shift_1'),
  is_hosteller: z.boolean().default(false),
});

function checkRoleRules(u) {
  if (u.role === 'student' && !u.roll_no) throw new HttpError(400, 'Students need a roll number.', { roll_no: 'Enter a roll number' });
  if (['hod', 'faculty', 'student', 'event_coordinator'].includes(u.role) && !u.department_id) {
    throw new HttpError(400, 'Choose a department for this role.', { department_id: 'Choose a department' });
  }
  if (u.role === 'maintenance' && !u.department_id) {
    throw new HttpError(400, 'Choose a service department for maintenance staff.', { department_id: 'Choose a department' });
  }
}

router.post('/users', allow('super_admin'), async (req, res) => {
  const u = parse(userSchema, req.body);
  checkRoleRules(u);
  const hash = await bcrypt.hash(u.password, 10);
  const { rows } = await query(
    `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, year, mentor_id, phone, shift, is_hosteller)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [u.name, u.email, hash, u.role, u.department_id ?? null, u.roll_no ?? null, u.year ?? null, u.mentor_id ?? null, u.phone ?? null, u.shift || 'shift_1', Boolean(u.is_hosteller)]
  );
  audit(req.user.id, 'create_user', 'user', rows[0].id, { role: u.role });
  res.status(201).json({ id: rows[0].id });
});

router.patch('/users/:id', allow('super_admin'), async (req, res) => {
  const id = Number(req.params.id);
  const u = parse(userSchema.omit({ password: true }).partial().extend({ active: z.boolean().optional() }), req.body);
  if (id === req.user.id && (u.active === false || (u.role && u.role !== req.user.role))) {
    throw new HttpError(400, 'You cannot disable your own account or change your own role.');
  }
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(u)) {
    params.push(v);
    sets.push(`${k} = $${params.length}`);
  }
  if (!sets.length) throw new HttpError(400, 'Nothing to update.');
  params.push(id);
  const { rowCount } = await query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length}`, params);
  if (!rowCount) throw new HttpError(404, 'User not found.');
  audit(req.user.id, 'update_user', 'user', id, u);
  res.json({ ok: true });
});

router.post('/users/:id/reset-password', allow('super_admin'), async (req, res) => {
  const { password } = parse(z.object({ password: z.string().min(8, 'Password must be at least 8 characters').max(72) }), req.body);
  const { rowCount } = await query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(password, 10), Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'User not found.');
  audit(req.user.id, 'reset_password', 'user', Number(req.params.id));
  res.json({ ok: true });
});

export default router;
