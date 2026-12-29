// Seed data for Timetable, Notices, Groups, and Results (SDNBVC Chromepet).
// Safe to run more than once: each block only runs while its table is empty.
import { pool } from '../src/db.js';

const q = (sql, p) => pool.query(sql, p);
const uid = async (email) => (await q('SELECT id FROM users WHERE email = $1', [email])).rows[0]?.id;
const empty = async (table) => Number((await q(`SELECT count(*) AS n FROM ${table}`)).rows[0].n) === 0;

export async function seedExtra() {
  const U = {};
  for (const [k, e] of Object.entries({
    campus: 'campusadmin@sdnbvc.edu.in',
    hodCs: 'hod.cs@sdnbvc.edu.in',
    facCs: 'faculty.cs@sdnbvc.edu.in',
    facCs2: 'faculty.cs2@sdnbvc.edu.in',
    facCom: 'faculty.com@sdnbvc.edu.in',
    facBba: 'faculty.bba@sdnbvc.edu.in',
    harini: 'student@sdnbvc.edu.in',
    anjali: 'anjali@sdnbvc.edu.in',
    bhavana: 'bhavana@sdnbvc.edu.in',
    gayathri: 'gayathri@sdnbvc.edu.in',
  })) U[k] = await uid(e);

  if (!U.campus) return console.log('SDNBVC seed users not found, skipping extra seed data.');
  const dept = async (code) => (await q('SELECT id FROM departments WHERE code = $1', [code])).rows[0]?.id;
  const room = async (no) => (await q('SELECT id FROM rooms WHERE room_no = $1', [no])).rows[0]?.id;

  const cs = await dept('CS');
  const com = await dept('BCOMG');
  const bba = await dept('BBA');

  if (await empty('timetable_slots')) {
    const morning = [['08:20', '09:10'], ['09:10', '10:00'], ['10:15', '11:05'], ['11:05', '11:55'], ['11:55', '12:50']];
    const afternoon = [['13:00', '13:50'], ['13:50', '14:40'], ['14:55', '15:45'], ['15:45', '16:35'], ['16:35', '17:30']];

    const csSubjects = {
      '3': ['Machine Learning', 'Data Analytics', 'Cloud Computing', 'Software Engineering', 'ML Practical'],
      '2': ['Data Structures', 'Database Systems', 'Operating Systems', 'Web Technology', 'DS Practical'],
      '1': ['Programming in C', 'Digital Logic', 'Discrete Mathematics', 'English Communication', 'C Practical'],
    };
    const csRooms = { '3': await room('M3'), '2': await room('M2'), '1': await room('M1') };
    const s1Room = await room('S1');
    const s16Room = await room('S16');

    for (let d = 1; d <= 5; d++) {
      for (let i = 0; i < morning.length; i++) {
        const swap = (i + d) % 2 === 0;
        const rows = [[3, swap ? U.facCs : U.facCs2], [2, swap ? U.facCs2 : U.facCs], [1, U.hodCs]];
        for (const [yr, teacher] of rows) {
          await q(
            `INSERT INTO timetable_slots (department_id, shift, year, weekday, start_time, end_time, subject, faculty_id, room_id, created_by)
             VALUES ($1,'shift_1',$2,$3,$4,$5,$6,$7,$8,$9)`,
            [cs, yr, d, morning[i][0], morning[i][1], csSubjects[yr][(i + d) % 5], teacher, csRooms[yr], U.hodCs]
          );
        }
        await q(
          `INSERT INTO timetable_slots (department_id, shift, year, weekday, start_time, end_time, subject, faculty_id, room_id, created_by)
           VALUES ($1,'aided',3,$2,$3,$4,$5,$6,$7,$8)`,
          [com, d, morning[i][0], morning[i][1], ['Corporate Accounting', 'Business Law', 'Cost Accounting', 'Marketing', 'Income Tax'][(i + d) % 5], U.facCom, s1Room, U.campus]
        );
        await q(
          `INSERT INTO timetable_slots (department_id, shift, year, weekday, start_time, end_time, subject, faculty_id, room_id, created_by)
           VALUES ($1,'shift_2',2,$2,$3,$4,$5,$6,$7,$8)`,
          [bba, d, afternoon[i][0], afternoon[i][1], ['Organizational Behaviour', 'Financial Management', 'Operations Research', 'Business Analytics', 'HRM'][(i + d) % 5], U.facBba, s16Room, U.campus]
        );
      }
    }
    console.log('SDNBVC Shift I, Aided & Shift II timetables created.');
  }

  if (await empty('announcements')) {
    await q(
      `INSERT INTO announcements (title, body, audience, pinned, created_by)
       VALUES ('Welcome to SDNBVC CampusOps', 'Gate passes, hall bookings (Golden Jubilee, Garden, Media Block & Main Auditorium), latecomers, complaints, shift-wise timetables and CIA results are now unified here.', 'all', TRUE, $1)`,
      [U.campus]
    );
    await q(
      `INSERT INTO announcements (title, body, audience, department_id, created_by)
       VALUES ('CIA II Timetable — B.Sc. Computer Science', 'Continuous Internal Assessment II for B.Sc. CS (Shift I) begins next Monday in IT Block (M1–M6). Check your Timetable and Results tabs.', 'department', $1, $2)`,
      [cs, U.hodCs]
    );
  }

  if (await empty('campus_groups')) {
    const g = async (name, desc, kind, owner, members) => {
      const id = (await q('INSERT INTO campus_groups (name, description, kind, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [name, desc, kind, owner])).rows[0].id;
      await q("INSERT INTO group_members (group_id, user_id, role) VALUES ($1,$2,'admin')", [id, owner]);
      for (const m of members) await q('INSERT INTO group_members (group_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, m]);
      return id;
    };
    const g1 = await g('B.Sc. CS Year 3 (Shift I — IT Block)', 'Class announcements, lab schedules and project updates', 'class', U.facCs, [U.harini, U.anjali, U.bhavana]);
    await q(
      `INSERT INTO group_messages (group_id, user_id, body)
       VALUES ($1,$2,'Please submit the Machine Learning record in M-LAB3 by Friday 12:30 PM.'),
              ($1,$3,'Ma''am, can we use an open Kaggle dataset for the mini project?'),
              ($1,$2,'Yes, any verified public dataset is fine.')`,
      [g1, U.facCs, U.harini]
    );
    await g('SDNBVC Code & AI Club', 'Weekly coding practice in IT Block M-LAB1', 'club', U.harini, [U.anjali, U.gayathri]);
    await g('Department of CS — Faculty', 'IT Block staff room coordination', 'staff', U.hodCs, [U.facCs, U.facCs2]);
  }

  if (await empty('assessments')) {
    const a = (
      await q(
        `INSERT INTO assessments (title, subject, department_id, year, semester, max_marks, pass_marks, status, created_by, published_at, published_by)
         VALUES ('CIA Test 1', 'Machine Learning', $1, 3, 5, 50, 20, 'published', $2, now() - interval '3 days', $2) RETURNING id`,
        [cs, U.facCs]
      )
    ).rows[0].id;
    for (const [s, m] of [[U.harini, 44], [U.anjali, 39], [U.bhavana, 18]]) {
      await q('INSERT INTO assessment_scores (assessment_id, student_id, marks, updated_by) VALUES ($1,$2,$3,$4)', [a, s, m, U.facCs]);
    }
    await q(
      `INSERT INTO assessments (title, subject, department_id, year, semester, max_marks, pass_marks, created_by)
       VALUES ('CIA Assignment 2', 'Data Analytics', $1, 3, 5, 20, 8, $2)`,
      [cs, U.facCs2]
    );
    console.log('SDNBVC CIA results created.');
  }
}

if (process.argv[1].endsWith('seed-extra.js')) {
  seedExtra().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
}
