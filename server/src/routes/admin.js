import { Router } from 'express';
import { query } from '../db.js';
import { allow } from '../middleware/auth.js';
import { where } from '../lib/where.js';

const router = Router();

// Who did what, kept permanently. Read-only: there is no endpoint that edits or removes audit rows.
router.get('/audit', allow('super_admin', 'campus_admin'), async (req, res) => {
  const w = where();
  if (req.query.action) w.add('a.action ILIKE ?', `%${req.query.action}%`);
  if (req.query.user) w.add('u.name ILIKE ?', `%${req.query.user}%`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '')) w.add('a.created_at >= ?::date', req.query.from);
  if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '')) w.add('a.created_at < (?::date + 1)', req.query.to);
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const base = `FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ${w.clause}`;
  const { rows: tot } = await query(`SELECT count(*) AS n ${base}`, w.params);
  const { rows } = await query(`SELECT a.id, a.action, a.entity, a.entity_id, a.meta, a.created_at, u.name AS user_name, u.role AS user_role ${base} ORDER BY a.id DESC LIMIT ${limit} OFFSET ${offset}`, w.params);
  res.json({ entries: rows, total: tot[0].n, limit, offset });
});

// A quick health report of the data held, for the administrator
router.get('/system/overview', allow('super_admin'), async (_req, res) => {
  const tables = ['users', 'latecomers', 'bookings', 'gate_passes', 'events', 'event_registrations', 'complaints', 'assessments', 'assessment_scores', 'campus_groups', 'group_messages', 'timetable_slots', 'announcements', 'notifications', 'audit_logs'];
  const counts = {};
  for (const t of tables) counts[t] = (await query(`SELECT count(*) AS n FROM ${t}`)).rows[0].n;
  const oldest = (await query('SELECT min(late_date)::text AS d FROM latecomers')).rows[0].d;
  const size = (await query('SELECT pg_size_pretty(pg_database_size(current_database())) AS s')).rows[0].s;
  res.json({ counts, oldest_latecomer_record: oldest, database_size: size });
});

export default router;
