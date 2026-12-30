// Usage: npm run db:setup          create tables + SDNBVC initial data (only if the database is empty)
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
    console.log('Database already has users, so existing data was kept and only missing tables/columns were added. (db:reset starts over and DELETES everything.)');
    return pool.end();
  }
  await seed();
  await pool.end();
}

async function seed() {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const dept = {};

  // Authentic SDNB Vaishnav College for Women (Autonomous), Chromepet Departments
  const depts = [
    // Academic - Computer Science & IT
    ['Computer Science (B.Sc. CS)', 'CS', 'academic', 'shift_1'],
    ['Computer Applications (B.C.A.)', 'BCA', 'academic', 'shift_1'],
    ['B.Sc. Computer Science with Artificial Intelligence', 'CSAI', 'academic', 'shift_2'],
    ['Computer Science with Data Science', 'CSDS', 'academic', 'shift_1'],
    ['Computer Science with Cognitive Systems', 'CSCOG', 'academic', 'shift_1'],
    ['M.Sc. Computer Science', 'MSCCS', 'academic', 'shift_1'],

    // Academic - Commerce & Management
    ['Commerce (General)', 'BCOMG', 'academic', 'aided'],
    ['Commerce (Corporate Secretaryship)', 'BCOMCS', 'academic', 'shift_1'],
    ['Commerce (Honours)', 'BCOMH', 'academic', 'shift_1'],
    ['Commerce (Accounting & Finance)', 'BCOMAF', 'academic', 'shift_2'],
    ['Commerce (Information Systems Management)', 'BCOMISM', 'academic', 'shift_2'],
    ['Commerce (Professional Accounting)', 'BCOMPA', 'academic', 'shift_1'],
    ['Commerce (Banking & Insurance Management)', 'BCOMBIM', 'academic', 'shift_2'],
    ['Commerce (Computer Applications)', 'BCOMCA', 'academic', 'shift_2'],
    ['Business Administration (B.B.A.)', 'BBA', 'academic', 'shift_2'],
    ['M.Com / M.A. HRM', 'MCOM', 'academic', 'shift_1'],

    // Academic - Sciences & Home Science
    ['Mathematics', 'MAT', 'academic', 'aided'],
    ['Physics', 'PHY', 'academic', 'aided'],
    ['Chemistry', 'CHEM', 'academic', 'aided'],
    ['Plant Biology & Plant Biotechnology', 'PBBT', 'academic', 'aided'],
    ['Statistics & Bio-Statistics', 'STAT', 'academic', 'aided'],
    ['Psychology & Counselling Psychology', 'PSY', 'academic', 'shift_1'],
    ['Clinical Nutrition & Dietetics / Home Science', 'CND', 'academic', 'aided'],

    // Academic - Arts, Media & Social Work
    ['Tamil', 'TAM', 'academic', 'aided'],
    ['English', 'ENG', 'academic', 'aided'],
    ['Hindi', 'HIN', 'academic', 'aided'],
    ['Sanskrit', 'SAN', 'academic', 'aided'],
    ['Visual Communication', 'VISCOM', 'academic', 'shift_1'],
    ['Journalism & Communication (M.A.)', 'MAJC', 'academic', 'shift_1'],
    ['Master of Social Work (M.S.W.)', 'MSW', 'academic', 'shift_1'],
    ['B.Voc. Travel & Tourism', 'BVOC', 'academic', 'shift_1'],

    // Campus Service & Maintenance Departments
    ['Electrical Maintenance', 'ELEC', 'service', 'all'],
    ['Plumbing & Water Supply', 'PLMB', 'service', 'all'],
    ['Housekeeping & Sanitation', 'HKP', 'service', 'all'],
    ['IT & Lab Support', 'ITS', 'service', 'all'],
    ['Civil & Furniture Maintenance', 'CIV', 'service', 'all'],
    ['Girls Hostel Administration', 'HOSTEL', 'service', 'all'],
    ['Library', 'LIB', 'service', 'all'],
    ['Sports & Indoor Stadium', 'SPORTS', 'service', 'all'],

    // Additional programmes shown in the college department directory
    ['B.A. History and Tourism', 'BAHT', 'academic', 'aided'],
    ['B.A. Economics', 'BAECO', 'academic', 'aided'],
    ['B.A. English (SFS)', 'ENGSFS', 'academic', 'shift_1'],
    ['French', 'FRE', 'academic', 'aided'],
    ['Physical Education', 'PE', 'academic', 'aided'],
    ['B.Sc. Nutrition Food Service Management & Dietetics', 'NFSM', 'academic', 'shift_1'],
    ['M.A. English', 'MAENG', 'academic', 'shift_1'],
    ['M.Sc. Counselling Psychology', 'MSCCP', 'academic', 'shift_1'],
    ['M.A. Economics', 'MAECO', 'academic', 'shift_1'],
    ['M.A. Tamil', 'MATAM', 'academic', 'shift_1'],
    ['M.Sc. Physics', 'MSPHY', 'academic', 'shift_1'],
    ['M.Sc. Chemistry', 'MSCHEM', 'academic', 'shift_1'],
    ['M.Com (General)', 'MCOMG', 'academic', 'shift_1'],
    ['M.Com (Corporate Secretaryship)', 'MCOMCS', 'academic', 'shift_1'],
    ['M.Com (Accounting & Finance)', 'MCOMAF', 'academic', 'shift_1'],
    ['M.Sc. Applicable Mathematics', 'MSCAM', 'academic', 'shift_1'],
    ['Research Department of Statistics', 'STATRES', 'academic', 'shift_1'],
    ['M.Sc. Home Science - Food Science, Nutrition & Dietetics', 'MSHS', 'academic', 'shift_1'],
    ['PG Department of Plant Biology & Plant Biotechnology', 'PGPBBT', 'academic', 'shift_1'],
    ['Department of Human Resource Management', 'HRM', 'academic', 'shift_1'],
  ];

  for (const [name, code, kind, shift] of depts) {
    dept[code] = (
      await q('INSERT INTO departments (name, code, kind, shift) VALUES ($1,$2,$3,$4) RETURNING id', [name, code, kind, shift])
    ).rows[0].id;
  }

  const user = async (name, email, role, d, extra = {}) =>
    (
      await q(
        `INSERT INTO users (name, email, password_hash, role, department_id, roll_no, year, mentor_id, phone, shift, is_hosteller)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [
          name,
          email,
          hash,
          role,
          d ? dept[d] : null,
          extra.roll || null,
          extra.year || null,
          extra.mentor || null,
          extra.phone || null,
          extra.shift || 'shift_1',
          Boolean(extra.hosteller),
        ]
      )
    ).rows[0].id;

  // Institutional Roles (@sdnbvc.edu.in)
  const admin = await user('Principal / Super Admin', 'admin@sdnbvc.edu.in', 'super_admin', null, { shift: 'all' });
  const campusAdmin = await user('Campus Operations Admin', 'campusadmin@sdnbvc.edu.in', 'campus_admin', null, { shift: 'all' });

  const hodCs = await user('Dr. Meera Raman (HOD - CS)', 'hod.cs@sdnbvc.edu.in', 'hod', 'CS', { shift: 'shift_1' });
  const hodCom = await user('Dr. Anitha Rao (HOD - Commerce)', 'hod.com@sdnbvc.edu.in', 'hod', 'BCOMG', { shift: 'aided' });
  const hodBba = await user('Dr. Subhashini K (HOD - Shift II)', 'hod.bba@sdnbvc.edu.in', 'hod', 'BBA', { shift: 'shift_2' });
  const hodViscom = await user('Dr. Revathi M (HOD - Viscom)', 'hod.viscom@sdnbvc.edu.in', 'hod', 'VISCOM', { shift: 'shift_1' });

  const facCs = await user('Prof. Kavitha S', 'faculty.cs@sdnbvc.edu.in', 'faculty', 'CS', { shift: 'shift_1' });
  const facCs2 = await user('Prof. Lakshmi N', 'faculty.cs2@sdnbvc.edu.in', 'faculty', 'CS', { shift: 'shift_1' });
  const facCom = await user('Prof. Divya R', 'faculty.com@sdnbvc.edu.in', 'faculty', 'BCOMG', { shift: 'aided' });
  const facBba = await user('Prof. Nithya V', 'faculty.bba@sdnbvc.edu.in', 'faculty', 'BBA', { shift: 'shift_2' });
  const facViscom = await user('Prof. Aarthi P', 'faculty.viscom@sdnbvc.edu.in', 'faculty', 'VISCOM', { shift: 'shift_1' });

  const coord = await user('Prof. Priya (Events & Cultural)', 'coordinator@sdnbvc.edu.in', 'event_coordinator', 'CS', { shift: 'all' });
  const security = await user('Ravi Kumar (Main Gate)', 'security@sdnbvc.edu.in', 'security', null, { shift: 'all' });
  await user('Selvam (Hostel & Rear Gate)', 'security2@sdnbvc.edu.in', 'security', null, { shift: 'all' });

  const mElec = await user('Murugan (Electrical)', 'electrical@sdnbvc.edu.in', 'maintenance', 'ELEC', { shift: 'all' });
  await user('Karthik (Plumbing)', 'plumbing@sdnbvc.edu.in', 'maintenance', 'PLMB', { shift: 'all' });
  await user('Suresh (IT & Lab Support)', 'it@sdnbvc.edu.in', 'maintenance', 'ITS', { shift: 'all' });
  await user('Rani (Housekeeping)', 'housekeeping@sdnbvc.edu.in', 'maintenance', 'HKP', { shift: 'all' });
  await user('Latha (Hostel Warden Desk)', 'hostel@sdnbvc.edu.in', 'maintenance', 'HOSTEL', { shift: 'all' });
  await user('Sundar (Library Support)', 'library@sdnbvc.edu.in', 'maintenance', 'LIB', { shift: 'all' });
  await user('Saravanan (Indoor Stadium)', 'sports@sdnbvc.edu.in', 'maintenance', 'SPORTS', { shift: 'all' });

  // Sample Student Roster across Aided, Shift I, Shift II, Day Scholars & Hostellers
  const students = [];
  const roster = [
    ['Harini S', 'student@sdnbvc.edu.in', 'CS', '24UCS001', 3, facCs, 'shift_1', false],
    ['Anjali M', 'anjali@sdnbvc.edu.in', 'CS', '24UCS002', 3, facCs, 'shift_1', true],
    ['Bhavana K', 'bhavana@sdnbvc.edu.in', 'CS', '24UCS003', 3, facCs, 'shift_1', false],
    ['Chitra P', 'chitra@sdnbvc.edu.in', 'CS', '25UCS014', 2, facCs2, 'shift_1', false],
    ['Deepa V', 'deepa@sdnbvc.edu.in', 'BCA', '25UBCA008', 2, facCs2, 'shift_1', true],
    ['Esha T', 'esha@sdnbvc.edu.in', 'BCOMG', '24ACOM001', 3, facCom, 'aided', false],
    ['Fathima R', 'fathima@sdnbvc.edu.in', 'BCOMG', '25ACOM012', 2, facCom, 'aided', false],
    ['Gayathri L', 'gayathri@sdnbvc.edu.in', 'BBA', '25SBBA005', 2, facBba, 'shift_2', false],
    ['Janani K', 'janani@sdnbvc.edu.in', 'BCOMAF', '24SCAF019', 3, facBba, 'shift_2', true],
    ['Keerthana R', 'keerthana@sdnbvc.edu.in', 'VISCOM', '24UVC007', 3, facViscom, 'shift_1', false],
  ];
  for (const [name, email, d, roll, year, mentor, shift, hosteller] of roster) {
    students.push(await user(name, email, 'student', d, { roll, year, mentor, shift, hosteller }));
  }

  // Campus boundary: SDNB Vaishnav College for Women, Chromepet, Chennai
  await q(`INSERT INTO settings (key, value) VALUES ('geofence', $1)`, [{ lat: 12.9559, lng: 80.1452, radius_m: 250 }]);
  await q(`INSERT INTO settings (key, value) VALUES ('shifts', $1)`, [
    {
      aided: { label: 'Aided Stream', start: '08:20', end: '12:50', late_cutoff: '08:25' },
      shift_1: { label: 'Shift I (Self-Financed)', start: '08:20', end: '12:50', late_cutoff: '08:25' },
      shift_2: { label: 'Shift II (Self-Financed)', start: '13:00', end: '17:30', late_cutoff: '13:05' },
    },
  ]);

  // =========================================================================
  // Authentic SDNBVC Infrastructure & Block-Wise Room Directory
  // =========================================================================
  // Tuple: [room_no, name, type, block, floor, capacity, facilities, bookable]
  const rooms = [];

  // 1. IT Block (Rooms M1 - M12 + Computer Labs)
  for (let i = 1; i <= 12; i++) {
    const floor = Math.floor((i - 1) / 4);
    const fac = floor >= 1 ? ['Smart board', 'Projector', 'Wi-Fi'] : ['Projector', 'Wi-Fi'];
    rooms.push([`M${i}`, `IT Block Classroom M${i}`, 'classroom', 'IT Block', floor, 60, fac, true]);
  }
  rooms.push(
    ['M-LAB1', 'IT Block Computer Lab 1', 'lab', 'IT Block', 0, 50, ['Wi-Fi', 'AC', 'Projector', 'Computers'], true],
    ['M-LAB2', 'IT Block Computer Lab 2', 'lab', 'IT Block', 1, 50, ['Wi-Fi', 'AC', 'Projector', 'Computers'], true],
    ['M-LAB3', 'AI & Data Science Lab', 'lab', 'IT Block', 2, 45, ['Wi-Fi', 'AC', 'Smart board', 'Computers'], true],
    ['M-LAB4', 'PG Computer Science Lab', 'lab', 'IT Block', 2, 40, ['Wi-Fi', 'AC', 'Computers'], true]
  );

  // 2. Aided Block (Continuous S1 - S15 + Core Science & Nutrition Labs)
  for (let i = 1; i <= 15; i++) {
    const floor = Math.floor((i - 1) / 5);
    rooms.push([`S${i}`, `Aided Block Classroom S${i}`, 'classroom', 'Aided Block', floor, 65, ['Projector', 'Wi-Fi'], true]);
  }
  rooms.push(
    ['AID-PHY', 'Physics Laboratory', 'lab', 'Aided Block', 1, 40, ['Lab benches', 'Equipment'], false],
    ['AID-CHEM', 'Chemistry Laboratory', 'lab', 'Aided Block', 1, 40, ['Lab benches', 'Fume hood'], false],
    ['AID-BIO', 'Plant Biology & Biotech Lab', 'lab', 'Aided Block', 0, 40, ['Lab benches', 'Microscopes'], false],
    ['AID-NUTR', 'Clinical Nutrition & Dietetics Lab', 'lab', 'Aided Block', 2, 35, ['Lab benches', 'Nutrition equipment'], false]
  );

  // 3. Evening Block (Continuous S16 - S30 continuing from Aided Block)
  for (let i = 16; i <= 30; i++) {
    const floor = Math.floor((i - 16) / 5);
    rooms.push([`S${i}`, `Evening Block Classroom S${i}`, 'classroom', 'Evening Block', floor, 65, ['Projector', 'Wi-Fi'], true]);
  }

  // 4. Autonomous Block (SB1 - SB12 + COE Office)
  for (let i = 1; i <= 12; i++) {
    const floor = Math.floor((i - 1) / 4);
    rooms.push([`SB${i}`, `Autonomous Block Classroom SB${i}`, 'classroom', 'Autonomous Block', floor, 60, ['Smart board', 'Projector', 'Wi-Fi'], true]);
  }
  rooms.push(['SB-COE', 'Controller of Examinations Hall', 'classroom', 'Autonomous Block', 0, 40, ['AC', 'Wi-Fi'], false]);

  // 5. Garden Block (Floor-wise: 1st Fl A1-A8, 2nd Fl B1-B8, 3rd Fl C1-C8, 4th Fl D1-D8 + 1 Seminar Hall)
  const gardenFloors = [
    [1, 'A'],
    [2, 'B'],
    [3, 'C'],
    [4, 'D'],
  ];
  for (const [fl, prefix] of gardenFloors) {
    for (let i = 1; i <= 8; i++) {
      rooms.push([`${prefix}${i}`, `Garden Block Classroom ${prefix}${i}`, 'classroom', 'Garden Block', fl, 60, ['Projector', 'Wi-Fi'], true]);
    }
  }
  rooms.push([
    'GB-SH1',
    'Garden Block Seminar Hall',
    'seminar_hall',
    'Garden Block',
    0,
    140,
    ['Smart board', 'Projector', 'Wi-Fi', 'AC', 'Sound system'],
    true,
  ]);

  // 6. Golden Jubilee Block (2 Seminar Halls + Central RFID Library + Digital Research Lab)
  rooms.push(
    ['GJB-SH1', 'Golden Jubilee Seminar Hall 1', 'seminar_hall', 'Golden Jubilee Block', 1, 180, ['Smart board', 'Projector', 'Wi-Fi', 'AC', 'Sound system'], true],
    ['GJB-SH2', 'Golden Jubilee Seminar Hall 2', 'seminar_hall', 'Golden Jubilee Block', 2, 150, ['Projector', 'Wi-Fi', 'AC', 'Sound system'], true],
    ['GJB-LIB', 'Central Automated Library (RFID/Koha)', 'library', 'Golden Jubilee Block', 0, 150, ['Wi-Fi', 'AC', 'Reading Hall', 'RFID'], false],
    ['GJB-DRL', 'Digital Research Lab (Library Wing)', 'lab', 'Golden Jubilee Block', 0, 48, ['Wi-Fi', 'AC', 'Computers'], true],
    ['GJB-CONF', 'IQAC & Placement Conference Hall', 'seminar_hall', 'Golden Jubilee Block', 3, 60, ['Smart board', 'Projector', 'Wi-Fi', 'AC'], true]
  );

  // 7. Media Block (1 Mini Auditorium + Viscom & Journalism Labs)
  rooms.push(
    ['MB-MINI-AUD', 'Media Block Mini Auditorium', 'auditorium', 'Media Block', 0, 250, ['Projector', 'Wi-Fi', 'AC', 'Sound system', 'Stage lighting'], true],
    ['MB-PREVIEW', 'Viscom Preview Theatre', 'seminar_hall', 'Media Block', 1, 70, ['Projector', 'AC', 'Sound system'], true],
    ['MB-STUDIO', 'Television & Audio Production Studio', 'lab', 'Media Block', 1, 30, ['AC', 'Studio lighting', 'Sound system'], true],
    ['MB-EDIT', 'Multimedia & Editing Lab', 'lab', 'Media Block', 2, 35, ['Wi-Fi', 'AC', 'Computers'], true]
  );

  // 8. Standalone Campus Venues
  rooms.push(
    ['AUD-MAIN', 'Main Auditorium', 'auditorium', 'Main Auditorium', 0, 650, ['Projector', 'Wi-Fi', 'AC', 'Sound system', 'Stage lighting'], true],
    ['SPORTS-IND', 'Indoor Stadium', 'sports', 'Indoor Stadium', 0, 400, ['Sound system', 'Badminton', 'Table Tennis', 'Volleyball'], true],
    ['HOSTEL-HALL', 'Girls Hostel Multipurpose Hall', 'hostel', 'Girls Hostel', 0, 120, ['Wi-Fi', 'Sound system'], true],
    ['HOSTEL-LAB', 'Girls Hostel Computer Lab', 'lab', 'Girls Hostel', 1, 30, ['Wi-Fi', 'AC', 'Computers'], false]
  );

  const roomId = {};
  for (const [no, name, type, block, floor, cap, fac, bookable] of rooms) {
    roomId[no] = (
      await q(
        'INSERT INTO rooms (room_no, name, type, block, floor, capacity, facilities, bookable) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
        [no, name, type, block, floor, cap, fac, bookable]
      )
    ).rows[0].id;
  }

  // Weekly room baseline schedule reflecting SDNBVC Shift I (08:20-12:50) & Shift II (13:00-17:30)
  const morningSlots = [['08:20', '09:10'], ['09:10', '10:00'], ['10:15', '11:05'], ['11:05', '11:55'], ['11:55', '12:50']];
  const afternoonSlots = [['13:00', '13:50'], ['13:50', '14:40'], ['14:55', '15:45'], ['15:45', '16:35'], ['16:35', '17:30']];

  const morningClasses = {
    M1: 'B.Sc. CS - Year 1 (Shift I)',
    M2: 'B.Sc. CS - Year 2 (Shift I)',
    M3: 'B.Sc. CS - Year 3 (Shift I)',
    S1: 'B.Com General - Year 3 (Aided)',
    A1: 'B.Sc. Visual Communication - Year 3 (Shift I)',
    SB1: 'B.C.A. - Year 2 (Shift I)',
  };
  for (const [no, label] of Object.entries(morningClasses)) {
    for (let wd = 1; wd <= 5; wd++) {
      for (const [s, e] of morningSlots) {
        await q('INSERT INTO room_schedule (room_id, weekday, start_time, end_time, label) VALUES ($1,$2,$3,$4,$5)', [roomId[no], wd, s, e, label]);
      }
    }
  }
  const afternoonClasses = {
    S16: 'B.B.A. - Year 2 (Shift II)',
    S17: 'B.Com A&F - Year 3 (Shift II)',
  };
  for (const [no, label] of Object.entries(afternoonClasses)) {
    for (let wd = 1; wd <= 5; wd++) {
      for (const [s, e] of afternoonSlots) {
        await q('INSERT INTO room_schedule (room_id, weekday, start_time, end_time, label) VALUES ($1,$2,$3,$4,$5)', [roomId[no], wd, s, e, label]);
      }
    }
  }
  for (let wd = 1; wd <= 5; wd++) {
    await q('INSERT INTO room_schedule (room_id, weekday, start_time, end_time, label) VALUES ($1,$2,$3,$4,$5)', [roomId['M-LAB1'], wd, '09:10', '11:55', 'CS Practical Sessions (Shift I)']);
  }

  // Sample operational records so dashboards work immediately on first launch
  const day = (n) => `current_date - ${n}`;
  const sampleLate = [
    [0, 1, '08:35', 'shift_1', 'Chromepet bus delay', 'collected'],
    [0, 4, '08:30', 'shift_1', 'Suburban train delay', 'returned'],
    [0, 9, '08:40', 'shift_1', 'Traffic at GST Road', 'returned'],
    [0, 15, '08:32', 'shift_1', 'Bus delay', 'returned'],
    [3, 2, '08:38', 'shift_1', 'Late arrival', 'collected'],
    [5, 3, '08:34', 'aided', 'Rain / waterlogging', 'returned'],
    [7, 1, '13:18', 'shift_2', 'Suburban train delay', 'collected'],
  ];
  for (const [idx, n, tm, sh, reason, cardStatus] of sampleLate) {
    await q(
      `INSERT INTO latecomers (student_id, recorded_by, department_id, late_date, late_time, reason, id_card_status, shift, gate_name)
       VALUES ($1,$2,(SELECT department_id FROM users WHERE id=$1), ${day(n)}, $3, $4, $5, $6, 'Main Gate')`,
      [students[idx], security, tm, reason, cardStatus, sh]
    );
  }

  await q(
    `INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status)
     VALUES ($1,$2,'Guest lecture on Cloud & AI Careers (CS Dept)', now() + interval '2 days', now() + interval '2 days 2 hours', 'pending')`,
    [roomId['GJB-SH1'], facCs]
  );
  await q(
    `INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status, approver_id, decided_at)
     VALUES ($1,$2,'Autonomous Board of Studies Meeting', now() + interval '1 day', now() + interval '1 day 2 hours', 'approved', $3, now())`,
    [roomId['GB-SH1'], facCom, campusAdmin]
  );

  const ev = await q(
    `INSERT INTO events (title, description, category, organizer_id, department_id, room_id, start_at, end_at, capacity, is_team, team_min, team_max, status, approver_id)
     VALUES ('Vaishnav TechFest & Code Sprint', 'Inter-departmental coding and AI challenge hosted in IT Block Labs.', 'technical', $1, $2, $3, now() + interval '5 days', now() + interval '5 days 4 hours', 80, TRUE, 2, 3, 'approved', $4) RETURNING id`,
    [coord, dept.CS, roomId['M-LAB1'], campusAdmin]
  );
  await q(
    `INSERT INTO bookings (room_id, requester_id, purpose, start_at, end_at, status, approver_id, decided_at, event_id)
     VALUES ($1,$2,'Event: Vaishnav TechFest & Code Sprint', now() + interval '5 days', now() + interval '5 days 4 hours','approved',$3, now(), $4)`,
    [roomId['M-LAB1'], coord, campusAdmin, ev.rows[0].id]
  );
  await q(
    `INSERT INTO events (title, description, category, organizer_id, department_id, room_id, start_at, end_at, capacity, status)
     VALUES ('Annual Cultural Fest — Shruthilaya', 'Classical music, dance, and drama showcase for Aided, Shift I & Shift II students.', 'cultural', $1, $2, $3, now() + interval '12 days', now() + interval '12 days 3 hours', 600, 'pending')`,
    [coord, dept.VISCOM, roomId['AUD-MAIN']]
  );

  const c1 = await q(
    `INSERT INTO complaints (raised_by, title, description, category, priority, block, location, department_id, assigned_to, status)
     VALUES ($1,'Smart board projector flickering in M3','The ceiling projector in IT Block Room M3 flickers during Shift I lectures.','electrical','medium','IT Block','M3 (IT Block)',$2,$3,'assigned') RETURNING id`,
    [facCs, dept.ELEC, mElec]
  );
  await q(
    `INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,'open','Complaint raised'),($1,$3,'assigned','Assigned to Electrical Maintenance')`,
    [c1.rows[0].id, facCs, campusAdmin]
  );
  const c2 = await q(
    `INSERT INTO complaints (raised_by, title, description, category, priority, block, location, department_id, status)
     VALUES ($1,'RO water dispenser leakage near Garden Block 1st floor','Water is leaking from the dispenser outside A2 corridor in Garden Block.','plumbing','urgent','Garden Block','1st Floor Corridor near A2',$2,'open') RETURNING id`,
    [facCom, dept.PLMB]
  );
  await q(
    `INSERT INTO complaint_updates (complaint_id, user_id, status, note) VALUES ($1,$2,'open','Complaint raised')`,
    [c2.rows[0].id, facCom]
  );

  await seedExtra();
  console.log(`SDNBVC CampusOps data initialized. Default account password: ${DEMO_PASSWORD}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
