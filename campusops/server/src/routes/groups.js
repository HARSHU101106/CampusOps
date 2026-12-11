import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { notify, audit } from '../lib/notify.js';

const router = Router();
const MODERATORS = ['campus_admin', 'super_admin']; // may review and moderate every group
const idList = z.array(z.coerce.number().int().positive()).max(100).default([]);

async function membership(groupId, user) {
  const { rows: g } = await query('SELECT * FROM campus_groups WHERE id = $1 AND active', [groupId]);
  if (!g[0]) throw new HttpError(404, 'Group not found.');
  const { rows: m } = await query('SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, user.id]);
  const moderator = MODERATORS.includes(user.role);
  if (!m[0] && !moderator) throw new HttpError(404, 'Group not found.');
  return { group: g[0], role: m[0]?.role || null, moderator, isAdmin: m[0]?.role === 'admin' || moderator };
}

/** Students may only add other students; staff may add anyone active. */
async function checkAddable(user, ids) {
  if (!ids.length) return [];
  const { rows } = await query('SELECT id, name, role FROM users WHERE id = ANY($1::int[]) AND active', [ids]);
  if (rows.length !== new Set(ids).size) throw new HttpError(400, 'One of the people you chose could not be found.');
  if (user.role === 'student' && rows.some((r) => r.role !== 'student')) throw new HttpError(403, 'Students can add other students to a group. Ask a staff member to add staff.');
  return rows;
}

// People picker for groups
router.get('/directory', async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ people: [] });
  const studentsOnly = req.user.role === 'student';
  const { rows } = await query(
    `SELECT u.id, u.name, u.role, u.roll_no, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.active AND u.id <> $2 AND (u.name ILIKE $1 OR u.roll_no ILIKE $1) AND ($3::boolean = FALSE OR u.role = 'student')
      ORDER BY u.name LIMIT 15`,
    [`%${q}%`, req.user.id, studentsOnly]
  );
  res.json({ people: rows });
});

router.get('/groups', async (req, res) => {
  const all = req.query.all === 'true' && MODERATORS.includes(req.user.role);
  const { rows } = await query(
    `SELECT g.id, g.name, g.description, g.kind, g.created_at, m.role AS my_role,
            (SELECT count(*) FROM group_members x WHERE x.group_id = g.id) AS member_count,
            (SELECT max(created_at) FROM group_messages x WHERE x.group_id = g.id AND x.deleted_at IS NULL) AS last_message_at
       FROM campus_groups g LEFT JOIN group_members m ON m.group_id = g.id AND m.user_id = $1
      WHERE g.active AND ($2::boolean OR m.user_id IS NOT NULL) ORDER BY last_message_at DESC NULLS LAST, g.created_at DESC`,
    [req.user.id, all]
  );
  res.json({ groups: rows });
});

const createSchema = z.object({
  name: z.string().trim().min(2, 'Enter a group name').max(80),
  description: z.string().trim().max(300).optional(),
  kind: z.enum(['class', 'club', 'project', 'staff', 'custom']).default('custom'),
  member_ids: idList,
});

router.post('/groups', async (req, res) => {
  if (['security', 'maintenance'].includes(req.user.role)) throw new HttpError(403, 'Your role cannot create groups.');
  const d = parse(createSchema, req.body);
  if (req.user.role === 'student' && ['staff', 'class'].includes(d.kind)) throw new HttpError(403, 'Students can create club, project or custom groups.', { kind: 'Choose club, project or custom' });
  const people = await checkAddable(req.user, d.member_ids);
  const id = await tx(async (db) => {
    const { rows } = await db.query('INSERT INTO campus_groups (name, description, kind, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [d.name, d.description || null, d.kind, req.user.id]);
    await db.query("INSERT INTO group_members (group_id, user_id, role) VALUES ($1,$2,'admin')", [rows[0].id, req.user.id]);
    for (const p of people) if (p.id !== req.user.id) await db.query("INSERT INTO group_members (group_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [rows[0].id, p.id]);
    return rows[0].id;
  });
  await notify(people.map((p) => p.id).filter((i) => i !== req.user.id), { title: `Added to group: ${d.name}`, body: `${req.user.name} added you.`, link: `/groups/${id}` });
  audit(req.user.id, 'create_group', 'group', id);
  res.status(201).json({ id });
});

router.get('/groups/:id', async (req, res) => {
  const { group, role, moderator } = await membership(Number(req.params.id), req.user);
  const { rows: members } = await query(
    `SELECT u.id, u.name, u.role AS user_role, u.roll_no, m.role FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = $1 ORDER BY (m.role = 'admin') DESC, u.name`, [group.id]);
  res.json({ group, members, my_role: role, moderator });
});

router.patch('/groups/:id', async (req, res) => {
  const { group, isAdmin } = await membership(Number(req.params.id), req.user);
  if (!isAdmin) throw new HttpError(403, 'Only group admins can change the group.');
  const d = parse(createSchema.pick({ name: true, description: true }).partial(), req.body);
  await query('UPDATE campus_groups SET name = COALESCE($1, name), description = COALESCE($2, description) WHERE id = $3', [d.name ?? null, d.description ?? null, group.id]);
  res.json({ ok: true });
});

router.delete('/groups/:id', async (req, res) => {
  const { group, isAdmin } = await membership(Number(req.params.id), req.user);
  if (!isAdmin) throw new HttpError(403, 'Only group admins can archive the group.');
  await query('UPDATE campus_groups SET active = FALSE WHERE id = $1', [group.id]); // archived, not erased
  audit(req.user.id, 'archive_group', 'group', group.id);
  res.json({ ok: true });
});

router.post('/groups/:id/members', async (req, res) => {
  const { group, isAdmin } = await membership(Number(req.params.id), req.user);
  if (!isAdmin) throw new HttpError(403, 'Only group admins can add people.');
  const { user_ids } = parse(z.object({ user_ids: idList.refine((a) => a.length > 0, 'Choose at least one person') }), req.body);
  const people = await checkAddable(req.user, user_ids);
  let added = 0;
  for (const p of people) {
    const r = await query("INSERT INTO group_members (group_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [group.id, p.id]);
    if (r.rowCount) added++;
  }
  await notify(people.map((p) => p.id), { title: `Added to group: ${group.name}`, body: `${req.user.name} added you.`, link: `/groups/${group.id}` });
  res.json({ added });
});

router.delete('/groups/:id/members/:userId', async (req, res) => {
  const { group, isAdmin } = await membership(Number(req.params.id), req.user);
  const target = Number(req.params.userId);
  if (target !== req.user.id && !isAdmin) throw new HttpError(403, 'Only group admins can remove other people.');
  const { rows: admins } = await query("SELECT user_id FROM group_members WHERE group_id = $1 AND role = 'admin'", [group.id]);
  if (admins.length === 1 && admins[0].user_id === target) throw new HttpError(409, 'A group needs at least one admin. Make someone else an admin first.');
  const { rowCount } = await query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [group.id, target]);
  if (!rowCount) throw new HttpError(404, 'That person is not in the group.');
  res.json({ ok: true });
});

router.patch('/groups/:id/members/:userId', async (req, res) => {
  const { group, isAdmin } = await membership(Number(req.params.id), req.user);
  if (!isAdmin) throw new HttpError(403, 'Only group admins can change roles.');
  const { role } = parse(z.object({ role: z.enum(['admin', 'member']) }), req.body);
  const target = Number(req.params.userId);
  if (role === 'member') {
    const { rows: admins } = await query("SELECT user_id FROM group_members WHERE group_id = $1 AND role = 'admin'", [group.id]);
    if (admins.length === 1 && admins[0].user_id === target) throw new HttpError(409, 'A group needs at least one admin.');
  }
  const { rowCount } = await query('UPDATE group_members SET role = $1 WHERE group_id = $2 AND user_id = $3', [role, group.id, target]);
  if (!rowCount) throw new HttpError(404, 'That person is not in the group.');
  res.json({ ok: true });
});

router.get('/groups/:id/messages', async (req, res) => {
  const { group } = await membership(Number(req.params.id), req.user);
  const after = Number(req.query.after) || 0;
  const { rows } = await query(
    `SELECT * FROM (SELECT m.id, m.body, m.created_at, m.user_id, u.name AS user_name, u.role AS user_role
       FROM group_messages m JOIN users u ON u.id = m.user_id WHERE m.group_id = $1 AND m.deleted_at IS NULL AND m.id > $2 ORDER BY m.id DESC LIMIT 100) x ORDER BY id`,
    [group.id, after]
  );
  res.json({ messages: rows });
});

router.post('/groups/:id/messages', async (req, res) => {
  const { group, role } = await membership(Number(req.params.id), req.user);
  if (!role) throw new HttpError(403, 'Join the group to post messages.');
  const { body } = parse(z.object({ body: z.string().trim().min(1, 'Write a message').max(1000, 'Keep it under 1000 characters') }), req.body);
  const { rows: recent } = await query("SELECT count(*) AS n FROM group_messages WHERE user_id = $1 AND created_at > now() - interval '1 minute'", [req.user.id]);
  if (recent[0].n >= 20) throw new HttpError(429, 'You are sending messages very quickly. Please wait a moment.');
  const { rows } = await query('INSERT INTO group_messages (group_id, user_id, body) VALUES ($1,$2,$3) RETURNING id, created_at', [group.id, req.user.id, body]);
  res.status(201).json({ id: rows[0].id, created_at: rows[0].created_at });
});

router.delete('/groups/:id/messages/:mid', async (req, res) => {
  const { group, isAdmin } = await membership(Number(req.params.id), req.user);
  const { rows } = await query('SELECT user_id FROM group_messages WHERE id = $1 AND group_id = $2 AND deleted_at IS NULL', [Number(req.params.mid), group.id]);
  if (!rows[0]) throw new HttpError(404, 'Message not found.');
  if (rows[0].user_id !== req.user.id && !isAdmin) throw new HttpError(403, 'You can only delete your own messages.');
  await query('UPDATE group_messages SET deleted_at = now(), deleted_by = $1 WHERE id = $2', [req.user.id, Number(req.params.mid)]);
  audit(req.user.id, 'delete_group_message', 'group', group.id, { message: Number(req.params.mid) });
  res.json({ ok: true });
});

export default router;
