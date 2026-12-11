// Demo content for the version 2 features. Safe to run more than once: each block only runs while its table is empty.
// Usage: npm run db:seed-extra
import { pool } from '../src/db.js';

const q = (sql, p) => pool.query(sql, p);
const uid = async (email) => (await q('SELECT id FROM users WHERE email = $1', [email])).rows[0]?.id;
const empty = async (table) => Number((await q(`SELECT count(*) AS n FROM ${table}`)).rows[0].n) === 0;

export async function seedExtra() {
  const U = {};
  for (const [k, e] of Object.entries({
    campus: 'campusadmin@campus.test', hodCs: 'hod.cs@campus.test', facCs: 'faculty.cs@campus.test', facCs2: 'faculty.cs2@campus.test', facCom: 'faculty.com@campus.test',
    harini: 'student@campus.test', anjali: 'anjali@campus.test', bhavana: 'bhavana@campus.test',
  })) U[k] = await uid(e);
  if (!U.campus) return console.log('Demo users not found, skipping extra demo data.');
  const dept = async (code) => (await q('SELECT id FROM departments WHERE code = $1', [code])).rows[0]?.id;
  const room = async (no) => (await q('SELECT id FROM rooms WHERE room_no = $1', [no])).rows[0]?.id;
  const cs = await dept('CS'), com = await dept('COM');

  if (await empty('timetable_slots')) {
    const periods = [['09:00', '10:00'], ['10:00', '11:00'], ['11:15', '12:15'], ['13:15', '14:15'], ['14:15', '15:15']];
    const subjects = {
      '3': ['Machine Learning', 'Data Analytics', 'Cloud Computing', 'Software Engineering', 'ML Lab'],
      '2': ['Data Structures', 'Database Systems', 'Operating Systems', 'Web Technology', 'DS Lab'],
      '1': ['Programming in C', 'Digital Logic', 'Discrete Maths', 'Communication Skills', 'C Lab'],
    };
    const roomOf = { '3': await room('201'), '2': await room('102'), '1': await room('101') };
    for (let d = 1; d <= 5; d++) {
      for (let i = 0; i < periods.length; i++) {
        const swap = (i + d) % 2 === 0;
        const t3 = swap ? U.facCs : U.facCs2;
        const t2 = swap ? U.facCs2 : U.facCs;
        const rows = [[3, t3], [2, t2], [1, U.hodCs]];
        for (const [yr, teacher] of rows) {
          await q('INSERT INTO timetable_slots (department_id, year, weekday, start_time, end_time, subject, faculty_id, room_id, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
            [cs, yr, d, periods[i][0], periods[i][1], subjects[yr][(i + d) % 5], teacher, roomOf[yr], U.hodCs]);
        }
        await q('INSERT INTO timetable_slots (department_id, year, weekday, start_time, end_time, subject, faculty_id, room_id, created_by) VALUES ($1,3,$2,$3,$4,$5,$6,$7,$8)',
          [com, d, periods[i][0], periods[i][1], ['Corporate Accounting', 'Business Law', 'Cost Accounting', 'Marketing', 'Taxation'][(i + d) % 5], U.facCom, await room('202'), campusId(U)]);
      }
    }
    console.log('Demo timetable created.');
  }

  if (await empty('announcements')) {
    await q("INSERT INTO announcements (title, body, audience, pinned, created_by) VALUES ('Welcome to CampusOps', 'Gate passes, hall bookings, events, complaints, timetables and results are now in one place. Use the menu on the left to get started.', 'all', TRUE, $1)", [U.campus]);
    await q("INSERT INTO announcements (title, body, audience, department_id, created_by) VALUES ('Internal test timetable', 'Internal Test 2 for Computer Science starts next week. Check your timetable and the results section.', 'department', $1, $2)", [cs, U.hodCs]);
  }

  if (await empty('campus_groups')) {
    const g = async (name, desc, kind, owner, members) => {
      const id = (await q('INSERT INTO campus_groups (name, description, kind, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [name, desc, kind, owner])).rows[0].id;
      await q("INSERT INTO group_members (group_id, user_id, role) VALUES ($1,$2,'admin')", [id, owner]);
      for (const m of members) await q('INSERT INTO group_members (group_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, m]);
      return id;
    };
    const g1 = await g('BSc CS Year 3', 'Class group for announcements and doubts', 'class', U.facCs, [U.harini, U.anjali, U.bhavana]);
    await q("INSERT INTO group_messages (group_id, user_id, body) VALUES ($1,$2,'Please submit the Machine Learning assignment by Friday.'), ($1,$3,'Ma''am, can we use a public dataset?'), ($1,$2,'Yes, any public dataset is fine.')", [g1, U.facCs, U.harini]);
    await g('Code Club', 'Weekly coding practice and project ideas', 'club', U.harini, [U.anjali]);
    await g('CS Faculty', 'Department staff room', 'staff', U.hodCs, [U.facCs, U.facCs2]);
  }

  if (await empty('assessments')) {
    const a = (await q(`INSERT INTO assessments (title, subject, department_id, year, semester, max_marks, pass_marks, status, created_by, published_at, published_by)
                        VALUES ('Internal Test 1', 'Machine Learning', $1, 3, 5, 50, 20, 'published', $2, now() - interval '3 days', $2) RETURNING id`, [cs, U.facCs])).rows[0].id;
    for (const [s, m] of [[U.harini, 42], [U.anjali, 38], [U.bhavana, 18]]) await q('INSERT INTO assessment_scores (assessment_id, student_id, marks, updated_by) VALUES ($1,$2,$3,$4)', [a, s, m, U.facCs]);
    await q(`INSERT INTO assessments (title, subject, department_id, year, semester, max_marks, pass_marks, created_by) VALUES ('Assignment 2', 'Data Analytics', $1, 3, 5, 20, 8, $2)`, [cs, U.facCs2]);
    console.log('Demo results created.');
  }
}

const campusId = (U) => U.campus;

if (process.argv[1].endsWith('seed-extra.js')) {
  seedExtra().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
