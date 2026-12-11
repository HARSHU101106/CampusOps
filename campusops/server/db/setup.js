// Usage: npm run db:setup          create tables + demo data (only if the database is empty)
//        npm run db:reset          drop everything, then recreate (DELETES ALL DATA)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';
import { seedExtra } from './seed-extra.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const reset = process.argv.includes('--reset');
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Campus@123';

const q = (sql, p) => pool.query(sql, p);

async function main() {
  if (reset) {
    await q(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    console.log('Dropped existing tables.');
  }
  await q(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  console.log('Tables ready.');

  const { rows } = await q('SELECT count(*) AS n FROM users');
  if (Number(rows[0].n) > 0) {
    console.log('Database already has users, so existing data was kept and only missing tables were added. (db:reset starts over and DELETES everything.)');
    return pool.end();
  }
  await seed();
  await pool.end();
}

async function seed() {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const dept = {};
  const depts = [
    ['Computer Science', 'CS', 'academic'], ['Commerce', 'COM', 'academic'], ['English', 'ENG', 'academic'], ['Mathematics', 'MAT', 'academic'],
    ['Electrical', 'ELEC', 'service'], ['Plumbing', 'PLMB', 'service'], ['Housekeeping', 'HKP', 'service'], ['IT Support', 'ITS', 'service'], ['Civil and Furniture', 'CIV', 'service'],
  ];
  for (const [name, code, kind] of depts) {
    dept[code] = (await q('INSERT INTO departments (name, code, kind) VALUES ($1,$2,$3) RETURNING id', [name, code, kind])).rows[0].id;
  }

  const user = async (name, email, role, d, extra = {}) =>
    (await q(
      `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, year, mentor_id, phone) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [name, email, hash, role, d ? dept[d] : null, extra.roll || null, extra.year || null, extra.mentor || null, extra.phone || null]
    )).rows[0].id;

  const admin = await user('Super Admin', 'admin@campus.test', 'super_admin');
  const campusAdmin = await user('Campus Administrator', 'campusadmin@campus.test', 'campus_admin');
  const hodCs = await user('Dr. Meera Raman', 'hod.cs@campus.test', 'hod', 'CS');
  const hodCom = await user('Dr. Anitha Rao', 'hod.com@campus.test', 'hod', 'COM');
  const facCs = await user('Prof. Kavitha S', 'faculty.cs@campus.test', 'faculty', 'CS');
  const facCs2 = await user('Prof. Lakshmi N', 'faculty.cs2@campus.test', 'faculty', 'CS');
  const facCom = await user('Prof. Divya R', 'faculty.com@campus.test', 'faculty', 'COM');
  const coord = await user('Priya Events', 'coordinator@campus.test', 'event_coordinator', 'CS');
  const security = await user('Ravi Kumar (Gate)', 'security@campus.test', 'security');
  await user('Selvam (Gate 2)', 'security2@campus.test', 'security');
  const mElec = await user('Murugan (Electrician)', 'electrical@campus.test', 'maintenance', 'ELEC');
  const mPlmb = await user('Karthik (Plumber)', 'plumbing@campus.test', 'maintenance', 'PLMB');
  await user('Suresh (IT Support)', 'it@campus.test', 'maintenance', 'ITS');
  await user('Rani (Housekeeping)', 'housekeeping@campus.test', 'maintenance', 'HKP');

  const students = [];
  const roster = [
    ['Harini S', 'student@campus.test', 'CS', 'CS24001', 3, facCs], ['Anjali M', 'anjali@campus.test', 'CS', 'CS24002', 3, facCs],
    ['Bhavana K', 'bhavana@campus.test', 'CS', 'CS24003', 3, facCs], ['Chitra P', 'chitra@campus.test', 'CS', 'CS24004', 2, facCs2],
    ['Deepa V', 'deepa@campus.test', 'CS', 'CS24005', 2, facCs2], ['Esha T', 'esha@campus.test', 'COM', 'COM24001', 3, facCom],
    ['Fathima R', 'fathima@campus.test', 'COM', 'COM24002', 2, facCom], ['Gayathri L', 'gayathri@campus.test', 'COM', 'COM24003', 1, facCom],
  ];
  for (const [name, email, d, roll, year, mentor] of roster) students.push(await user(name, email, 'student', d, { roll, year, mentor }));

  // Campus boundary: SDNB Vaishnav College for Women, Chromepet (approximate; check it on the map in Administration)
  await q(`INSERT INTO settings (key, value) VALUES ('geofence', $1)`, [{ lat: 12.9559, lng: 80.1452, radius_m: 250 }]);

  const rooms = [
    ['101', 'Classroom 101', 'classroom', 1, 60, ['Smart board', 'Projector', 'Wi-Fi']],
    ['102', 'Classroom 102', 'classroom', 1, 60, ['Projector', 'Wi-Fi']],
    ['103', 'Classroom 103', 'classroom', 1, 45, ['Wi-Fi']],
    ['201', 'Classroom 201', 'classroom', 2, 70, ['Smart board', 'Projector', 'Wi-Fi', 'AC']],
    ['202', 'Classroom 202', 'classroom', 2, 50, ['Projector', 'Wi-Fi']],
    ['G-LAB1', 'Computer Lab 1', 'lab', 0, 40, ['Wi-Fi', 'AC', 'Projector', 'Computers']],
    ['G-LAB2', 'Computer Lab 2', 'lab', 0, 40, ['Wi-Fi', 'AC', 'Computers']],
    ['PHY-LAB', 'Physics Lab', 'lab', 1, 30, ['Lab benches']],
    ['SH-1', 'Seminar Hall', 'seminar_hall', 2, 150, ['Smart board', 'Projector', 'Wi-Fi', 'AC', 'Sound system']],
    ['SH-2', 'Mini Seminar Hall', 'seminar_hall', 1, 80, ['Projector', 'Wi-Fi', 'AC']],
    ['AUD', 'Main Auditorium', 'auditorium', 0, 600, ['Projector', 'Wi-Fi', 'AC', 'Sound system', 'Stage lighting']],
  ];
  const roomId = {};
  for (const [no, name, type, floor, cap, fac] of rooms) {
    roomId[no] = (await q('INSERT INTO rooms (room_no, name, type, floor, capacity, facilities) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [no, name, type, floor, cap, fac])).rows[0].id;
  }
  // Weekly timetable (Mon-Fri). weekday 1 = Monday.
  const slots = [['09:00', '10:00'], ['10:00', '11:00'], ['11:15', '12:15'], ['13:15', '14:15'], ['14:15', '15:15']];
  const classes = { '101': 'BSc CS - Year 1', '102': 'BSc CS - Year 2', '103': 'BCom - Year 2', '201': 'BSc CS - Year 3', '202': 'BA English - Year 1' };
  for (const [no, label] of Object.entries(classes)) {
    for (let wd = 1; wd <= 5; wd++) for (const [s, e] of slots) await q('INSERT INTO room_schedule (room_id, weekday, start_time, end_time, label) VALUES ($1,$2,$3,$4,$5)', [roomId[no], wd, s, e, label]);
  }
  for (let wd = 1; wd <= 5; wd++) await q('INSERT INTO room_schedule (room_id, weekday, start_time, end_time, label) VALUES ($1,$2,$3,$4,$5)', [roomId['G-LAB1'], wd, '10:00', '13:00', 'Practical sessions']);

  // A few sample records so dashboards are not empty on first launch
  const day = (n) => `current_date - ${n}`;
  for (const [i, n] of [[0, 1], [0, 4], [0, 9], [0, 15], [3, 2], [3, 6], [5, 3]]) {
    await q(
      `INSERT INTO latecomers (student_id, recorded_by, department_id, late_date, late_time, reason, id_card_status) VALUES ($1,$2,(SELECT department_id FROM users WHERE id=$1), ${day(n)}, '09:25', 'Bus delay', $3)`,
      [students[i], security, n === 1 ? 'collected' : 'returned']
    );
  }
  await q(`INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status) VALUES ($1,$2,'Guest lecture on cloud careers', now() + interval '2 days', now() + interval '2 days 2 hours', 'pending')`, [roomId['SH-1'], facCs]);
  await q(`INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status, approver_id, decided_at) VALUES ($1,$2,'Department meeting', now() + interval '1 day', now() + interval '1 day 1 hour', 'approved', $3, now())`, [roomId['SH-2'], facCom, campusAdmin]);
  const ev = await q(
    `INSERT INTO events (title, description, category, organizer_id, department_id, room_id, start_at, end_at, capacity, is_team, team_min, team_max, status, approver_id)
     VALUES ('Code Sprint 2026', 'A four-hour team coding challenge open to all departments. Bring a laptop.', 'technical', $1, $2, $3, now() + interval '5 days', now() + interval '5 days 4 hours', 60, TRUE, 2, 3, 'approved', $4) RETURNING id`,
    [coord, dept.CS, roomId['G-LAB1'], campusAdmin]
  );
  await q(`INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status, approver_id, decided_at, event_id) VALUES ($1,$2,'Event: Code Sprint 2026', now() + interval '5 days', now() + interval '5 days 4 hours','approved',$3, now(), $4)`, [roomId['G-LAB1'], coord, campusAdmin, ev.rows[0].id]);
  await q(`INSERT INTO events (title, description, category, organizer_id, department_id, room_id, start_at, end_at, capacity, status) VALUES ('Cultural Evening', 'Music, dance and short plays by students. Open to the whole campus.', 'cultural', $1, $2, $3, now() + interval '12 days', now() + interval '12 days 3 hours', 500, 'pending')`, [coord, dept.CS, roomId['AUD']]);
  const c1 = await q(`INSERT INTO complaints (raised_by, title, description, category, priority, location, department_id, assigned_to, status) VALUES ($1,'Tube light flickering','The tube light in the third-row bay keeps flickering and gives students headaches.','electrical','medium','Classroom 201',$2,$3,'assigned') RETURNING id`, [facCs, dept.ELEC, mElec]);
  await q(`INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,'open','Complaint raised'),($1,$3,'assigned','Assignment updated by administrator')`, [c1.rows[0].id, facCs, campusAdmin]);
  const c2 = await q(`INSERT INTO complaints (raised_by, title, description, category, priority, location, department_id, status) VALUES ($1,'Water leakage near staff room','Water is leaking from the pipe near the first-floor staff room and the floor is slippery.','plumbing','urgent','1st floor corridor',$2,'open') RETURNING id`, [facCom, dept.PLMB]);
  await q(`INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,'open','Complaint raised')`, [c2.rows[0].id, facCom]);
  await seedExtra();
  console.log(`Demo data created. All demo accounts use the password: ${DEMO_PASSWORD}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
