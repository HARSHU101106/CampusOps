import { Router } from 'express';
import { z } from 'zod';
import { query, tx } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { notify, audit } from '../lib/notify.js';
import { sendCsv } from '../lib/csv.js';

const router = Router();
const CREATORS = ['faculty', 'hod'];
const READERS = ['faculty', 'hod', 'campus_admin', 'super_admin'];
const ADMINS = ['campus_admin', 'super_admin'];

const SELECT = `SELECT a.id, a.title, a.subject, a.department_id, d.name AS department_name, a.year, a.semester, a.max_marks::float AS max_marks,
                       a.pass_marks::float AS pass_marks, a.status, a.created_by, u.name AS created_by_name, a.published_at, a.created_at,
                       (SELECT count(*) FROM users s WHERE s.role = 'student' AND s.active AND s.department_id = a.department_id AND s.year = a.year) AS class_size,
                       (SELECT count(*) FROM assessment_scores x WHERE x.assessment_id = a.id AND (x.marks IS NOT NULL OR x.absent)) AS entered
                  FROM assessments a JOIN departments d ON d.id = a.department_id JOIN users u ON u.id = a.created_by`;

/** Who may open / edit / publish this assessment? Its author, the HOD of its department, and (read only) administrators. */
function access(user, a) {
  const owner = a.created_by === user.id;
  const hod = user.role === 'hod' && user.department_id === a.department_id;
  return { read: owner || hod || ADMINS.includes(user.role), write: owner || hod };
}
async function load(id) {
  const { rows } = await query(`${SELECT} WHERE a.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, 'Assessment not found.');
  return rows[0];
}

router.get('/assessments', allow(...READERS), async (req, res) => {
  const { role, id, department_id } = req.user;
  const where = role === 'faculty' ? 'WHERE a.created_by = $1' : role === 'hod' ? 'WHERE a.department_id = $1' : '';
  const params = role === 'faculty' ? [id] : role === 'hod' ? [department_id] : [];
  const { rows } = await query(`${SELECT} ${where} ORDER BY a.created_at DESC LIMIT 300`, params);
  res.json({ assessments: rows });
});

const createSchema = z.object({
  title: z.string().trim().min(2, 'Enter a title, for example Internal Test 1').max(100),
  subject: z.string().trim().min(2, 'Enter the subject').max(80),
  department_id: z.coerce.number().int().positive().optional(),
  year: z.coerce.number().int().min(1, 'Choose a year').max(6),
  semester: z.coerce.number().int().min(1).max(12).nullable().optional(),
  max_marks: z.coerce.number().positive('Maximum marks must be more than 0').max(1000),
  pass_marks: z.coerce.number().min(0).max(1000).default(0),
}).refine((a) => a.pass_marks <= a.max_marks, { message: 'Pass marks cannot be more than maximum marks', path: ['pass_marks'] });

router.post('/assessments', allow(...CREATORS), async (req, res) => {
  const d = parse(createSchema, req.body);
  const { rows } = await query(
    `INSERT INTO assessments (title, subject, department_id, year, semester, max_marks, pass_marks, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [d.title, d.subject, req.user.department_id, d.year, d.semester ?? null, d.max_marks, d.pass_marks, req.user.id] // staff create for their own department
  );
  audit(req.user.id, 'create_assessment', 'assessment', rows[0].id);
  res.status(201).json({ id: rows[0].id });
});

async function roster(a) {
  const { rows } = await query(
    `SELECT s.id AS student_id, s.name, s.roll_no, x.marks::float AS marks, COALESCE(x.absent, FALSE) AS absent, x.remarks
       FROM users s LEFT JOIN assessment_scores x ON x.student_id = s.id AND x.assessment_id = $1
      WHERE s.role = 'student' AND s.active AND s.department_id = $2 AND s.year = $3 ORDER BY s.roll_no`,
    [a.id, a.department_id, a.year]
  );
  return rows;
}
const stats = (a, rows) => {
  const marks = rows.filter((r) => r.marks !== null && !r.absent).map((r) => r.marks);
  return {
    entered: rows.filter((r) => r.marks !== null || r.absent).length, total: rows.length, appeared: marks.length,
    average: marks.length ? Math.round((marks.reduce((x, y) => x + y, 0) / marks.length) * 100) / 100 : null,
    highest: marks.length ? Math.max(...marks) : null, lowest: marks.length ? Math.min(...marks) : null,
    passed: marks.filter((m) => m >= a.pass_marks).length,
  };
};

router.get('/assessments/:id', allow(...READERS), async (req, res) => {
  const a = await load(Number(req.params.id));
  const acc = access(req.user, a);
  if (!acc.read) throw new HttpError(404, 'Assessment not found.');
  const students = await roster(a);
  res.json({ assessment: a, students, stats: stats(a, students), can_edit: acc.write });
});

router.put('/assessments/:id/scores', allow(...CREATORS), async (req, res) => {
  const a = await load(Number(req.params.id));
  if (!access(req.user, a).write) throw new HttpError(403, 'Only the creator or the HOD can enter marks.');
  if (a.status === 'published') throw new HttpError(409, 'Unpublish the results before editing marks.');
  const { scores } = parse(z.object({ scores: z.array(z.object({
    student_id: z.coerce.number().int().positive(), marks: z.coerce.number().min(0).nullable().optional(), absent: z.boolean().optional(), remarks: z.string().trim().max(200).nullable().optional(),
  })).max(500) }), req.body);
  const valid = new Set((await roster(a)).map((r) => r.student_id));
  for (const s of scores) {
    if (!valid.has(s.student_id)) throw new HttpError(400, 'One of the students is not in this class.');
    if (s.marks != null && s.marks > a.max_marks) throw new HttpError(400, `Marks cannot be more than ${a.max_marks}.`, { marks: `Maximum is ${a.max_marks}` });
    if (s.absent && s.marks != null) throw new HttpError(400, 'An absent student cannot have marks.');
  }
  await tx(async (db) => {
    for (const s of scores) {
      if (s.marks == null && !s.absent && !s.remarks) { await db.query('DELETE FROM assessment_scores WHERE assessment_id = $1 AND student_id = $2', [a.id, s.student_id]); continue; }
      await db.query(
        `INSERT INTO assessment_scores (assessment_id, student_id, marks, absent, remarks, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6, now())
         ON CONFLICT (assessment_id, student_id) DO UPDATE SET marks = EXCLUDED.marks, absent = EXCLUDED.absent, remarks = EXCLUDED.remarks, updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [a.id, s.student_id, s.absent ? null : s.marks ?? null, !!s.absent, s.remarks || null, req.user.id]
      );
    }
  });
  audit(req.user.id, 'enter_scores', 'assessment', a.id, { count: scores.length });
  res.json({ ok: true, saved: scores.length });
});

router.post('/assessments/:id/publish', allow(...CREATORS), async (req, res) => {
  const a = await load(Number(req.params.id));
  if (!access(req.user, a).write) throw new HttpError(403, 'Only the creator or the HOD can publish.');
  if (a.status === 'published') throw new HttpError(409, 'Already published.');
  const rows = await roster(a);
  const missing = rows.filter((r) => r.marks === null && !r.absent).length;
  if (!rows.length) throw new HttpError(409, 'There are no students in this class.');
  if (missing && !req.body?.allow_incomplete) throw new HttpError(409, `${missing} student(s) have no marks yet. Enter marks (or mark them absent) before publishing.`);
  await query("UPDATE assessments SET status = 'published', published_at = now(), published_by = $1 WHERE id = $2", [req.user.id, a.id]);
  await notify(rows.filter((r) => r.marks !== null || r.absent).map((r) => r.student_id), { title: 'Result published', body: `${a.subject}: ${a.title}`, link: '/results' });
  audit(req.user.id, 'publish_results', 'assessment', a.id);
  res.json({ ok: true, notified: rows.length - missing });
});

router.post('/assessments/:id/unpublish', allow(...CREATORS), async (req, res) => {
  const a = await load(Number(req.params.id));
  if (!access(req.user, a).write) throw new HttpError(403, 'Only the creator or the HOD can unpublish.');
  if (a.status !== 'published') throw new HttpError(409, 'These results are not published.');
  await query("UPDATE assessments SET status = 'draft', published_at = NULL WHERE id = $1", [a.id]);
  audit(req.user.id, 'unpublish_results', 'assessment', a.id);
  res.json({ ok: true });
});

router.delete('/assessments/:id', allow(...CREATORS), async (req, res) => {
  const a = await load(Number(req.params.id));
  if (!access(req.user, a).write) throw new HttpError(403, 'Only the creator or the HOD can delete this.');
  if (a.status === 'published') throw new HttpError(409, 'Published results cannot be deleted. Unpublish first.');
  await query('DELETE FROM assessments WHERE id = $1', [a.id]);
  audit(req.user.id, 'delete_assessment', 'assessment', a.id);
  res.json({ ok: true });
});

router.get('/assessments/:id/export.csv', allow(...READERS), async (req, res) => {
  const a = await load(Number(req.params.id));
  if (!access(req.user, a).read) throw new HttpError(404, 'Assessment not found.');
  const rows = (await roster(a)).map((r) => ({ ...r, result: r.absent ? 'Absent' : r.marks === null ? '' : r.marks >= a.pass_marks ? 'Pass' : 'Fail' }));
  sendCsv(res, `results-${a.id}.csv`, [{ key: 'roll_no', label: 'Roll no' }, { key: 'name', label: 'Name' }, { key: 'marks', label: `Marks (out of ${a.max_marks})` }, { key: 'result', label: 'Result' }, { key: 'remarks', label: 'Remarks' }], rows);
});

// Student view: only PUBLISHED results, only their own
router.get('/my-results', allow('student'), async (req, res) => {
  const { rows } = await query(
    `SELECT a.id, a.title, a.subject, a.year, a.semester, a.max_marks::float AS max_marks, a.pass_marks::float AS pass_marks, a.published_at,
            x.marks::float AS marks, x.absent, x.remarks,
            (SELECT round(avg(y.marks)::numeric, 1)::float FROM assessment_scores y WHERE y.assessment_id = a.id AND y.marks IS NOT NULL) AS class_average
       FROM assessment_scores x JOIN assessments a ON a.id = x.assessment_id
      WHERE x.student_id = $1 AND a.status = 'published' ORDER BY a.semester NULLS LAST, a.published_at DESC`,
    [req.user.id]
  );
  const results = rows.map((r) => ({ ...r, percentage: r.marks === null ? null : Math.round((r.marks / r.max_marks) * 1000) / 10, outcome: r.absent ? 'absent' : r.marks >= r.pass_marks ? 'pass' : 'fail' }));
  const scored = results.filter((r) => r.marks !== null);
  const summary = {
    count: results.length,
    percentage: scored.length ? Math.round((scored.reduce((a, r) => a + r.marks, 0) / scored.reduce((a, r) => a + r.max_marks, 0)) * 1000) / 10 : null,
    passed: results.filter((r) => r.outcome === 'pass').length, failed: results.filter((r) => r.outcome === 'fail').length,
  };
  res.json({ results, summary });
});

export default router;
