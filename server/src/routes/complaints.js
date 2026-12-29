import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { notify, audit } from '../lib/notify.js';
import { uploadPhoto, verifyImage } from '../lib/upload.js';
import { where, isDate } from '../lib/where.js';
import { sendCsv } from '../lib/csv.js';

const router = Router();
const RAISERS = ['student', 'faculty', 'hod', 'campus_admin', 'security', 'event_coordinator', 'maintenance'];
const ADMINS = ['campus_admin', 'super_admin'];
const CATEGORIES = ['electrical', 'plumbing', 'housekeeping', 'it', 'civil', 'hostel', 'library', 'sports', 'other'];
const PRIORITIES = ['low', 'medium', 'high', 'urgent'];
const STATUSES = ['open', 'assigned', 'in_progress', 'resolved', 'closed'];
// Each complaint category is routed to the service department with this code.
const CATEGORY_DEPT = { electrical: 'ELEC', plumbing: 'PLMB', housekeeping: 'HKP', it: 'ITS', civil: 'CIV', hostel: 'HOSTEL', library: 'LIB', sports: 'SPORTS' };

const SELECT = `SELECT c.id, c.title, c.description, c.category, c.priority, c.block, c.location, c.status, c.photo_file, c.resolution_note,
                       c.resolved_at, c.created_at, c.raised_by, u.name AS raised_by_name, u.role AS raised_by_role,
                       u.department_id AS raiser_department_id, c.department_id, d.name AS department_name,
                       c.assigned_to, a.name AS assigned_to_name
                  FROM complaints c JOIN users u ON u.id = c.raised_by LEFT JOIN departments d ON d.id = c.department_id
                  LEFT JOIN users a ON a.id = c.assigned_to`;

function scope(req, w) {
  const { role, id, department_id } = req.user;
  if (role === 'maintenance') w.add('(c.assigned_to = ? OR (c.department_id = ? AND c.assigned_to IS NULL))', id, department_id);
  else if (role === 'hod') w.add('(u.department_id = ? OR c.raised_by = ?)', department_id, id);
  else if (!ADMINS.includes(role)) w.add('c.raised_by = ?', id);
  return w;
}

function canSee(user, c) {
  if (ADMINS.includes(user.role)) return true;
  if (c.raised_by === user.id) return true;
  if (user.role === 'hod') return c.raiser_department_id === user.department_id;
  if (user.role === 'maintenance') return c.assigned_to === user.id || (c.department_id === user.department_id && !c.assigned_to);
  return false;
}

router.get('/complaints', async (req, res) => {
  const w = scope(req, where());
  const q = req.query;
  if (STATUSES.includes(q.status)) w.add('c.status = ?', q.status);
  if (q.open === 'true') w.add("c.status IN ('open','assigned','in_progress')");
  if (PRIORITIES.includes(q.priority)) w.add('c.priority = ?', q.priority);
  if (CATEGORIES.includes(q.category)) w.add('c.category = ?', q.category);
  if (q.block) w.add('c.block = ?', String(q.block));
  if (q.department_id) w.add('c.department_id = ?', Number(q.department_id));
  if (q.mine === 'true') w.add('c.raised_by = ?', req.user.id);
  if (q.assigned_to_me === 'true') w.add('c.assigned_to = ?', req.user.id);
  const { rows } = await query(
    `${SELECT} ${w.clause} ORDER BY (c.status IN ('resolved','closed')), array_position(ARRAY['urgent','high','medium','low'], c.priority), c.created_at DESC LIMIT 300`,
    w.params
  );
  res.json({ complaints: rows });
});

router.get('/complaints/report', allow('campus_admin', 'super_admin', 'hod'), async (req, res) => {
  const w = where();
  if (req.user.role === 'hod') w.add('u.department_id = ?', req.user.department_id);
  if (isDate(req.query.from)) w.add('c.created_at >= ?::date', req.query.from);
  if (isDate(req.query.to)) w.add("c.created_at < (?::date + 1)", req.query.to);
  if (req.query.format === 'csv') {
    const { rows } = await query(`${SELECT} ${w.clause} ORDER BY c.created_at DESC LIMIT 5000`, w.params);
    return sendCsv(res, 'complaints-report.csv', [
      { key: 'id', label: 'ID' }, { key: 'created_at', label: 'Raised at' }, { key: 'title', label: 'Title' }, { key: 'category', label: 'Category' },
      { key: 'priority', label: 'Priority' }, { key: 'status', label: 'Status' }, { key: 'block', label: 'Block' }, { key: 'location', label: 'Location' },
      { key: 'raised_by_name', label: 'Raised by' }, { key: 'department_name', label: 'Assigned dept' }, { key: 'assigned_to_name', label: 'Assigned to' },
      { key: 'resolved_at', label: 'Resolved at' }, { key: 'resolution_note', label: 'Resolution' },
    ], rows);
  }
  const base = `FROM complaints c JOIN users u ON u.id = c.raised_by ${w.clause}`;
  const [byStatus, byCategory, byPriority, byDept, avg] = await Promise.all([
    query(`SELECT c.status AS key, count(*) AS n ${base} GROUP BY c.status`, w.params),
    query(`SELECT c.category AS key, count(*) AS n ${base} GROUP BY c.category ORDER BY n DESC`, w.params),
    query(`SELECT c.priority AS key, count(*) AS n ${base} GROUP BY c.priority`, w.params),
    query(`SELECT coalesce(d.name,'Unassigned') AS key, count(*) AS n FROM complaints c JOIN users u ON u.id = c.raised_by LEFT JOIN departments d ON d.id = c.department_id ${w.clause} GROUP BY 1 ORDER BY n DESC`, w.params),
    query(`SELECT round((avg(extract(epoch FROM (c.resolved_at - c.created_at)) / 3600))::numeric, 1)::float AS hours ${base} ${w.clause ? 'AND' : 'WHERE'} c.resolved_at IS NOT NULL`, w.params),
  ]);
  res.json({ by_status: byStatus.rows, by_category: byCategory.rows, by_priority: byPriority.rows, by_department: byDept.rows, avg_resolution_hours: avg.rows[0].hours });
});

router.get('/complaints/:id', async (req, res) => {
  const { rows } = await query(`${SELECT} WHERE c.id = $1`, [Number(req.params.id)]);
  const c = rows[0];
  if (!c || !canSee(req.user, c)) throw new HttpError(404, 'Complaint not found.');
  const { rows: updates } = await query(
    `SELECT cu.id, cu.status, cu.note, cu.created_at, u.name AS user_name, u.role AS user_role FROM complaint_updates cu JOIN users u ON u.id = cu.user_id
      WHERE cu.complaint_id = $1 ORDER BY cu.created_at, cu.id`, [c.id]);
  res.json({ complaint: c, updates });
});

const createSchema = z.object({
  title: z.string().trim().min(4, 'Enter a short title').max(120),
  description: z.string().trim().min(10, 'Describe the problem (at least 10 characters)').max(1500),
  category: z.enum(CATEGORIES, { error: 'Choose a category' }),
  priority: z.enum(PRIORITIES, { error: 'Choose a priority' }),
  block: z.string().trim().max(80).optional(),
  location: z.string().trim().max(120).optional(),
});

// multipart/form-data: text fields + optional "photo" file
router.post('/complaints', allow(...RAISERS), (req, res, next) => uploadPhoto(req, res, (err) => (err ? next(err) : next())), async (req, res) => {
  const d = parse(createSchema, req.body);
  const photo = verifyImage(req.file);
  let deptId = null;
  if (CATEGORY_DEPT[d.category]) {
    const { rows } = await query('SELECT id FROM departments WHERE code = $1', [CATEGORY_DEPT[d.category]]);
    deptId = rows[0]?.id ?? null;
  }
  const { rows } = await query(
    `INSERT INTO complaints (raised_by, title, description, category, priority, block, location, department_id, photo_file)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [req.user.id, d.title, d.description, d.category, d.priority, d.block || null, d.location || null, deptId, photo]
  );
  await query('INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,$3,$4)', [rows[0].id, req.user.id, 'open', 'Complaint raised']);
  const { rows: staff } = await query(
    `SELECT id FROM users WHERE active AND (role = 'campus_admin' OR (role = 'maintenance' AND department_id = $1))`, [deptId]);
  await notify(staff.map((s) => s.id).filter((i) => i !== req.user.id), {
    title: `${d.priority === 'urgent' ? 'Urgent complaint' : 'New complaint'}: ${d.title}`,
    body: `${req.user.name} raised a ${d.category} complaint${d.location ? ' at ' + d.location : ''}.`,
    link: `/complaints/${rows[0].id}`,
  });
  audit(req.user.id, 'raise_complaint', 'complaint', rows[0].id);
  res.status(201).json({ id: rows[0].id });
});

router.patch('/complaints/:id/assign', allow(...ADMINS), async (req, res) => {
  const d = parse(z.object({
    department_id: z.coerce.number().int().positive().nullable().optional(),
    assigned_to: z.coerce.number().int().positive().nullable().optional(),
    priority: z.enum(PRIORITIES).optional(),
  }), req.body);
  const { rows } = await query(`${SELECT} WHERE c.id = $1`, [Number(req.params.id)]);
  const c = rows[0];
  if (!c) throw new HttpError(404, 'Complaint not found.');
  if (['resolved', 'closed'].includes(c.status)) throw new HttpError(409, 'This complaint is already resolved.');
  const deptId = d.department_id === undefined ? c.department_id : d.department_id;
  if (d.assigned_to) {
    const { rows: m } = await query("SELECT department_id FROM users WHERE id = $1 AND role = 'maintenance' AND active", [d.assigned_to]);
    if (!m[0]) throw new HttpError(400, 'Choose a maintenance staff member.', { assigned_to: 'Choose a maintenance staff member' });
    if (deptId && m[0].department_id !== deptId) throw new HttpError(400, 'That staff member belongs to a different department.', { assigned_to: 'Pick someone from the assigned department' });
  }
  const assignee = d.assigned_to === undefined ? c.assigned_to : d.assigned_to;
  const status = assignee && c.status === 'open' ? 'assigned' : c.status;
  await query('UPDATE complaints SET department_id = $1, assigned_to = $2, priority = $3, status = $4 WHERE id = $5', [deptId, assignee, d.priority || c.priority, status, c.id]);
  await query('INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,$3,$4)', [c.id, req.user.id, status, 'Assignment updated by administrator']);
  await notify([assignee !== c.assigned_to ? assignee : null, c.raised_by], { title: 'Complaint updated', body: `"${c.title}" was assigned or reprioritised.`, link: `/complaints/${c.id}` });
  audit(req.user.id, 'assign_complaint', 'complaint', c.id, d);
  res.json({ ok: true });
});

router.patch('/complaints/:id/status', async (req, res) => {
  const d = parse(z.object({ status: z.enum(['in_progress', 'resolved', 'closed', 'open']), note: z.string().trim().max(500).optional() }), req.body);
  const { rows } = await query(`${SELECT} WHERE c.id = $1`, [Number(req.params.id)]);
  const c = rows[0];
  if (!c || !canSee(req.user, c)) throw new HttpError(404, 'Complaint not found.');
  const { role, id } = req.user;
  const isWorker = role === 'maintenance';
  const isRaiser = c.raised_by === id;
  let ok = false;
  if (ADMINS.includes(role)) ok = true;
  else if (isWorker && ['in_progress', 'resolved'].includes(d.status)) ok = true;
  else if (isRaiser && ['closed', 'open'].includes(d.status) && c.status === 'resolved') ok = true; // confirm or reopen
  if (!ok) throw new HttpError(403, 'You cannot make that change.');
  if (d.status === 'resolved' && !d.note) throw new HttpError(400, 'Add a resolution note.', { note: 'Describe what was done' });
  if (c.status === 'closed') throw new HttpError(409, 'This complaint is closed.');
  const assignTo = isWorker && !c.assigned_to ? id : c.assigned_to; // a worker who picks up an unassigned job owns it
  await query(
    `UPDATE complaints SET status = $1, assigned_to = $2,
            resolution_note = CASE WHEN $1 = 'resolved' THEN $3 ELSE resolution_note END,
            resolved_at = CASE WHEN $1 = 'resolved' THEN now() WHEN $1 = 'open' THEN NULL ELSE resolved_at END
      WHERE id = $4`,
    [d.status, assignTo, d.note || null, c.id]
  );
  await query('INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,$3,$4)', [c.id, id, d.status, d.note || null]);
  const label = { in_progress: 'is in progress', resolved: 'was resolved', closed: 'was closed', open: 'was reopened' }[d.status];
  const { rows: admins } = d.status === 'open' ? await query("SELECT id FROM users WHERE role = 'campus_admin' AND active") : { rows: [] };
  await notify([isRaiser ? null : c.raised_by, ...admins.map((a) => a.id)], { title: 'Complaint update', body: `"${c.title}" ${label}.${d.note ? ' ' + d.note : ''}`, link: `/complaints/${c.id}` });
  audit(id, `complaint_${d.status}`, 'complaint', c.id);
  res.json({ ok: true });
});

router.get('/maintenance-staff', allow(...ADMINS), async (req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.name, u.department_id, d.name AS department_name,
            (SELECT count(*) FROM complaints c WHERE c.assigned_to = u.id AND c.status IN ('assigned','in_progress')) AS active_jobs
       FROM users u LEFT JOIN departments d ON d.id = u.department_id WHERE u.role = 'maintenance' AND u.active ORDER BY u.name`);
  res.json({ staff: rows });
});

export default router;
