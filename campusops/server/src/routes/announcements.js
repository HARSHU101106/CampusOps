import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { audit } from '../lib/notify.js';

const router = Router();
const ADMINS = ['campus_admin', 'super_admin'];

// SQL that decides whether announcement `a` is for a user with role $1 and department $2
export const VISIBLE = `(a.expires_at IS NULL OR a.expires_at > now()) AND (
  a.audience = 'all'
  OR (a.audience = 'students' AND $1::text = 'student')
  OR (a.audience = 'staff' AND $1::text <> 'student')
  OR (a.audience = 'department' AND a.department_id = $2::int))`;

export async function visibleAnnouncements(user, limit = 50) {
  const { rows } = await query(
    `SELECT a.id, a.title, a.body, a.audience, a.department_id, d.name AS department_name, a.pinned, a.created_at, a.expires_at, u.name AS author_name, a.created_by
       FROM announcements a JOIN users u ON u.id = a.created_by LEFT JOIN departments d ON d.id = a.department_id
      WHERE ${VISIBLE} ORDER BY a.pinned DESC, a.created_at DESC LIMIT ${limit}`,
    [user.role, user.department_id]
  );
  return rows;
}

router.get('/announcements', async (req, res) => res.json({ announcements: await visibleAnnouncements(req.user) }));

router.post('/announcements', allow('campus_admin', 'super_admin', 'hod'), async (req, res) => {
  const d = parse(z.object({
    title: z.string().trim().min(3, 'Enter a title').max(120),
    body: z.string().trim().min(3, 'Write the notice').max(2000),
    audience: z.enum(['all', 'students', 'staff', 'department']).default('all'),
    pinned: z.boolean().optional(),
    expires_at: z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), 'Enter a valid date').nullable().optional(),
  }), req.body);
  let dept = null;
  if (req.user.role === 'hod') {
    if (d.audience !== 'department') throw new HttpError(403, 'HODs can post notices to their own department only.', { audience: 'Choose "My department"' });
    dept = req.user.department_id;
  } else if (d.audience === 'department') {
    dept = Number(req.body.department_id);
    if (!dept) throw new HttpError(400, 'Choose a department.', { department_id: 'Choose a department' });
  }
  const { rows } = await query(
    'INSERT INTO announcements (title, body, audience, department_id, pinned, created_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [d.title, d.body, d.audience, dept, !!d.pinned, req.user.id, d.expires_at || null]
  );
  // alert everyone who can see it
  await query(
    `INSERT INTO notifications (user_id, title, body, link)
     SELECT u.id, $1, left($2, 140), '/notices' FROM users u
      WHERE u.active AND u.id <> $3 AND ($4 = 'all' OR ($4 = 'students' AND u.role = 'student') OR ($4 = 'staff' AND u.role <> 'student') OR ($4 = 'department' AND u.department_id = $5))`,
    [`Notice: ${d.title}`, d.body, req.user.id, d.audience, dept]
  );
  audit(req.user.id, 'post_announcement', 'announcement', rows[0].id);
  res.status(201).json({ id: rows[0].id });
});

router.delete('/announcements/:id', allow('campus_admin', 'super_admin', 'hod'), async (req, res) => {
  const { rows } = await query('SELECT created_by FROM announcements WHERE id = $1', [Number(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Notice not found.');
  if (!ADMINS.includes(req.user.role) && rows[0].created_by !== req.user.id) throw new HttpError(403, 'You can only remove your own notices.');
  await query('DELETE FROM announcements WHERE id = $1', [Number(req.params.id)]);
  audit(req.user.id, 'delete_announcement', 'announcement', Number(req.params.id));
  res.json({ ok: true });
});

export default router;
