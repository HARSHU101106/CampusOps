import { Router } from 'express';
import { query } from '../db.js';
import { config } from '../config.js';
import { visibleAnnouncements } from './announcements.js';

const router = Router();
const one = async (sql, params = []) => (await query(sql, params)).rows[0];
const many = async (sql, params = []) => (await query(sql, params)).rows;

const builders = {
  async super_admin() {
    return {
      users_by_role: await many('SELECT role, count(*) AS n FROM users WHERE active GROUP BY role ORDER BY role'),
      total_users: (await one('SELECT count(*) AS n FROM users WHERE active')).n,
      pending: {
        bookings: (await one("SELECT count(*) AS n FROM bookings WHERE status = 'pending'")).n,
        events: (await one("SELECT count(*) AS n FROM events WHERE status = 'pending'")).n,
        gate_passes: (await one("SELECT count(*) AS n FROM gate_passes WHERE status = 'pending'")).n,
      },
      open_complaints: (await one("SELECT count(*) AS n FROM complaints WHERE status IN ('open','assigned','in_progress')")).n,
      recent_activity: await many(
        `SELECT a.action, a.entity, a.created_at, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.created_at DESC LIMIT 8`),
    };
  },
  async campus_admin() {
    return {
      pending: {
        bookings: (await one("SELECT count(*) AS n FROM bookings WHERE status = 'pending'")).n,
        events: (await one("SELECT count(*) AS n FROM events WHERE status = 'pending'")).n,
        gate_passes: (await one("SELECT count(*) AS n FROM gate_passes WHERE status = 'pending'")).n,
      },
      today_bookings: await many(
        `SELECT b.id, r.name AS room_name, b.purpose, b.start_at, b.end_at, u.name AS requester_name FROM bookings b JOIN rooms r ON r.id = b.room_id JOIN users u ON u.id = b.requester_id
          WHERE b.status = 'approved' AND (b.start_at AT TIME ZONE $1)::date = (now() AT TIME ZONE $1)::date ORDER BY b.start_at LIMIT 8`, [config.tz]),
      complaints_by_priority: await many("SELECT priority AS key, count(*) AS n FROM complaints WHERE status IN ('open','assigned','in_progress') GROUP BY priority"),
      students_outside: await many(
        `SELECT g.id, s.name AS student_name, s.roll_no, g.expected_return_at, (g.expected_return_at < now()) AS overdue
           FROM gate_passes g JOIN users s ON s.id = g.student_id WHERE g.status = 'exited' ORDER BY g.expected_return_at LIMIT 8`),
    };
  },
  async hod(u) {
    const d = u.department_id;
    return {
      pending: {
        bookings: (await one("SELECT count(*) AS n FROM bookings b JOIN users r ON r.id = b.requester_id WHERE b.status = 'pending' AND r.department_id = $1", [d])).n,
        events: (await one("SELECT count(*) AS n FROM events WHERE status = 'pending' AND department_id = $1", [d])).n,
        gate_passes: (await one("SELECT count(*) AS n FROM gate_passes g JOIN users s ON s.id = g.student_id WHERE g.status = 'pending' AND s.department_id = $1", [d])).n,
      },
      late_this_month: (await one("SELECT count(*) AS n FROM latecomers WHERE department_id = $1 AND late_date >= date_trunc('month', current_date)", [d])).n,
      repeat_offenders: await many(
        `SELECT s.name AS student_name, s.roll_no, count(*) AS late_count FROM latecomers l JOIN users s ON s.id = l.student_id
          WHERE l.department_id = $1 AND l.late_date > (current_date - $2::int) GROUP BY s.id, s.name, s.roll_no HAVING count(*) >= $3 ORDER BY count(*) DESC LIMIT 5`,
        [d, config.lateWindowDays, config.lateThreshold]),
      open_complaints: (await one(
        "SELECT count(*) AS n FROM complaints c JOIN users r ON r.id = c.raised_by WHERE c.status IN ('open','assigned','in_progress') AND r.department_id = $1", [d])).n,
      students_outside: (await one("SELECT count(*) AS n FROM gate_passes g JOIN users s ON s.id = g.student_id WHERE g.status = 'exited' AND s.department_id = $1", [d])).n,
    };
  },
  async faculty(u) {
    return {
      my_bookings_pending: (await one("SELECT count(*) AS n FROM bookings WHERE requester_id = $1 AND status = 'pending'", [u.id])).n,
      my_open_complaints: (await one("SELECT count(*) AS n FROM complaints WHERE raised_by = $1 AND status IN ('open','assigned','in_progress')", [u.id])).n,
      mentee_requests: await many(
        `SELECT g.id, s.name AS student_name, s.roll_no, g.type, g.reason, g.out_at FROM gate_passes g JOIN users s ON s.id = g.student_id
          WHERE g.status = 'pending' AND s.mentor_id = $1 ORDER BY g.created_at LIMIT 6`, [u.id]),
      my_events: await many("SELECT id, title, status, start_at FROM events WHERE organizer_id = $1 AND end_at > now() ORDER BY start_at LIMIT 5", [u.id]),
    };
  },
  async student(u) {
    return {
      active_pass: await one(
        `SELECT id, type, status, out_at, expected_return_at, CASE WHEN status = 'exited' AND expected_return_at < now() THEN 'overdue' ELSE status END AS effective_status
           FROM gate_passes WHERE student_id = $1 AND status IN ('pending','approved','exited') AND NOT (status = 'approved' AND expected_return_at < now())
          ORDER BY created_at DESC LIMIT 1`, [u.id]),
      upcoming_events: await many(
        `SELECT e.id, e.title, e.start_at, r.name AS room_name FROM event_registrations g JOIN events e ON e.id = g.event_id LEFT JOIN rooms r ON r.id = e.room_id
          WHERE g.user_id = $1 AND g.status = 'registered' AND e.status = 'approved' AND e.end_at > now() ORDER BY e.start_at LIMIT 4`, [u.id]),
      late_count: (await one('SELECT count(*) AS n FROM latecomers WHERE student_id = $1 AND late_date > (current_date - $2::int)', [u.id, config.lateWindowDays])).n,
      late_window_days: config.lateWindowDays,
      open_events: (await one("SELECT count(*) AS n FROM events WHERE status = 'approved' AND start_at > now()")).n,
    };
  },
  async security() {
    return {
      expected_out_today: await many(
        `SELECT g.id, s.name AS student_name, s.roll_no, g.out_at, g.expected_return_at FROM gate_passes g JOIN users s ON s.id = g.student_id
          WHERE g.status = 'approved' AND g.expected_return_at > now() AND (g.out_at AT TIME ZONE $1)::date <= (now() AT TIME ZONE $1)::date ORDER BY g.out_at LIMIT 10`, [config.tz]),
      outside_now: await many(
        `SELECT g.id, s.name AS student_name, s.roll_no, g.exit_at, g.expected_return_at, (g.expected_return_at < now()) AS overdue
           FROM gate_passes g JOIN users s ON s.id = g.student_id WHERE g.status = 'exited' ORDER BY g.expected_return_at LIMIT 10`),
      late_today: (await one("SELECT count(*) AS n FROM latecomers WHERE late_date = (now() AT TIME ZONE $1)::date", [config.tz])).n,
      cards_to_return: (await one("SELECT count(*) AS n FROM latecomers WHERE id_card_status = 'collected'")).n,
    };
  },
  async maintenance(u) {
    return {
      by_status: await many(
        `SELECT status AS key, count(*) AS n FROM complaints WHERE assigned_to = $1 OR (department_id = $2 AND assigned_to IS NULL) GROUP BY status`, [u.id, u.department_id]),
      urgent: await many(
        `SELECT id, title, priority, status, location, created_at FROM complaints
          WHERE (assigned_to = $1 OR (department_id = $2 AND assigned_to IS NULL)) AND status IN ('open','assigned','in_progress')
          ORDER BY array_position(ARRAY['urgent','high','medium','low'], priority), created_at LIMIT 6`, [u.id, u.department_id]),
    };
  },
  async event_coordinator(u) {
    return {
      my_events_by_status: await many('SELECT status AS key, count(*) AS n FROM events WHERE organizer_id = $1 GROUP BY status', [u.id]),
      total_registrations: (await one("SELECT count(*) AS n FROM event_registrations g JOIN events e ON e.id = g.event_id WHERE e.organizer_id = $1 AND g.status = 'registered'", [u.id])).n,
      next_events: await many(
        `SELECT e.id, e.title, e.status, e.start_at, e.capacity,
                (SELECT count(*) FROM event_registrations g WHERE g.event_id = e.id AND g.status = 'registered') AS registered_count
           FROM events e WHERE e.organizer_id = $1 AND e.end_at > now() ORDER BY e.start_at LIMIT 5`, [u.id]),
    };
  },
};

router.get('/dashboard', async (req, res) => {
  const build = builders[req.user.role];
  const data = build ? await build(req.user) : {};
  data.announcements = await visibleAnnouncements(req.user, 3);
  if (req.user.role === 'student') {
    data.latest_results = await many(
      `SELECT a.id, a.subject, a.title, x.marks::float AS marks, x.absent, a.max_marks::float AS max_marks, a.published_at
         FROM assessment_scores x JOIN assessments a ON a.id = x.assessment_id WHERE x.student_id = $1 AND a.status = 'published' ORDER BY a.published_at DESC LIMIT 3`, [req.user.id]);
  }
  res.json({ role: req.user.role, data });
});

export default router;
