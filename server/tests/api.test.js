// Integration tests: run the real Express app against a real PostgreSQL test database.
// The test database is wiped and re-seeded at the start, so NEVER point TEST_DATABASE_URL at real data.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import http from 'node:http';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://campusops:campusops@localhost:5432/campusops_test';
const PASSWORD = 'Campus@123';

let server, base, pool;
const sessions = {};
const hrs = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

async function login(email) {
  if (sessions[email]) return sessions[email];
  const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD }) });
  assert.equal(res.status, 200, `login ${email}`);
  sessions[email] = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  return sessions[email];
}
async function call(email, method, path, body, raw = false) {
  const headers = { Cookie: await login(email) };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${base}/api${path}`, { method, headers, body: payload });
  if (raw) return res;
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* csv etc */ }
  return { status: res.status, json, text };
}
const U = {
  admin: 'admin@campus.test', campus: 'campusadmin@campus.test', hodCs: 'hod.cs@campus.test', hodCom: 'hod.com@campus.test',
  facCs: 'faculty.cs@campus.test', facCs2: 'faculty.cs2@campus.test', facCom: 'faculty.com@campus.test', coord: 'coordinator@campus.test',
  security: 'security@campus.test', elec: 'electrical@campus.test', plmb: 'plumbing@campus.test',
  harini: 'student@campus.test', anjali: 'anjali@campus.test', bhavana: 'bhavana@campus.test', gayathri: 'gayathri@campus.test', esha: 'esha@campus.test',
};

before(async () => {
  execFileSync('node', ['db/setup.js', '--reset'], { env: process.env, stdio: 'pipe' });
  const { app } = await import('../src/index.js');
  ({ pool } = await import('../src/db.js'));
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server?.close(); await pool?.end(); });

test('authentication', async () => {
  const bad = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: U.harini, password: 'wrong' }) });
  assert.equal(bad.status, 401);
  const none = await fetch(`${base}/api/dashboard`);
  assert.equal(none.status, 401);
  const me = await call(U.harini, 'GET', '/auth/me');
  assert.equal(me.json.user.role, 'student');
  assert.equal(me.json.user.password_hash, undefined);
  const empty = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(empty.status, 400);
});

test('role-based access is enforced by the server', async () => {
  assert.equal((await call(U.harini, 'GET', '/users')).status, 403);
  assert.equal((await call(U.harini, 'POST', '/rooms', { room_no: 'X' })).status, 403);
  assert.equal((await call(U.harini, 'GET', '/complaints')).status, 200);
  assert.equal((await call(U.facCs, 'POST', '/users', {})).status, 403);
  assert.equal((await call(U.security, 'GET', '/bookings?scope=approvals')).status, 403);
  assert.equal((await call(U.elec, 'POST', '/latecomers', {})).status, 403);
  assert.equal((await call(U.harini, 'POST', '/bookings', {})).status, 403);
  assert.equal((await call(U.facCs, 'PUT', '/settings/geofence', { lat: 1, lng: 1, radius_m: 100 })).status, 403);
  assert.equal((await call(U.hodCs, 'GET', '/users')).status, 200);
  const hodUsers = (await call(U.hodCs, 'GET', '/users')).json.users;
  assert.ok(hodUsers.every((u) => u.department_name === 'Computer Science'), 'HOD only sees own department');
});

test('every role gets its dashboard', async () => {
  for (const email of Object.values(U)) {
    const r = await call(email, 'GET', '/dashboard');
    assert.equal(r.status, 200, email);
    assert.ok(r.json.data, email);
  }
});

test('module 1: latecomers, ID cards, repeat offenders, reports', async () => {
  const students = (await call(U.security, 'GET', '/users/students?q=Gayathri')).json.students;
  assert.equal(students.length, 1);
  const sid = students[0].id;
  const today = new Date().toISOString().slice(0, 10);
  const invalid = await call(U.security, 'POST', '/latecomers', { student_id: sid, late_date: 'nope', late_time: '9:5' });
  assert.equal(invalid.status, 400);
  assert.ok(invalid.json.fields.late_date);
  let last;
  for (let i = 0; i < 3; i++) last = await call(U.security, 'POST', '/latecomers', { student_id: sid, late_date: today, late_time: '09:30', reason: 'Traffic', id_card_collected: i === 0 });
  assert.equal(last.status, 201);
  assert.equal(last.json.late_count, 3);
  assert.equal(last.json.repeat, true);
  const repeat = (await call(U.hodCom, 'GET', '/latecomers/repeat')).json.students;
  assert.ok(repeat.find((s) => s.student_id === sid), 'repeat offender listed for HOD');
  const hodNotifs = (await call(U.hodCom, 'GET', '/notifications')).json.notifications;
  assert.ok(hodNotifs.some((n) => n.title === 'Repeat latecomer'));
  // HOD of another department cannot see them
  const csView = (await call(U.hodCs, 'GET', '/latecomers')).json.records;
  assert.ok(!csView.some((r) => r.student_id === sid));
  const recs = (await call(U.security, 'GET', `/latecomers?student_id=${sid}`)).json.records;
  const collected = recs.find((r) => r.id_card_status === 'collected');
  assert.ok(collected);
  assert.equal((await call(U.security, 'PATCH', `/latecomers/${collected.id}/id-card`, { status: 'returned' })).status, 200);
  assert.equal((await call(U.security, 'PATCH', `/latecomers/${collected.id}/id-card`, { status: 'returned' })).status, 409);
  const own = (await call(U.gayathri, 'GET', '/latecomers')).json.records;
  assert.ok(own.length >= 3 && own.every((r) => r.student_id === sid), 'student sees only own records');
  const csv = await call(U.hodCom, 'GET', '/latecomers/report.csv');
  assert.equal(csv.status, 200);
  assert.match(csv.text, /^Date,Time,Student/);
});

test('module 2: rooms, filters, live availability', async () => {
  const all = (await call(U.harini, 'GET', '/rooms')).json.rooms;
  assert.ok(all.length >= 10);
  const big = (await call(U.harini, 'GET', '/rooms?min_capacity=100')).json.rooms;
  assert.ok(big.length && big.every((r) => r.capacity >= 100));
  const ac = (await call(U.harini, 'GET', '/rooms?facilities=AC,Projector')).json.rooms;
  assert.ok(ac.length && ac.every((r) => r.facilities.includes('AC') && r.facilities.includes('Projector')));
  // A weekday 10:30 in the campus timezone: classroom 101 is in a timetable slot, Auditorium is free.
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7)); // next Monday
  const at = new Date(`${d.toISOString().slice(0, 10)}T05:00:00Z`).toISOString(); // 10:30 IST
  const rooms = (await call(U.harini, 'GET', `/rooms?at=${encodeURIComponent(at)}`)).json.rooms;
  assert.equal(rooms.find((r) => r.room_no === '101').status, 'occupied');
  assert.equal(rooms.find((r) => r.room_no === 'AUD').status, 'available');
  const created = await call(U.campus, 'POST', '/rooms', { room_no: 'T-1', name: 'Test Room', type: 'classroom', floor: 3, capacity: 30, facilities: ['Wi-Fi'] });
  assert.equal(created.status, 201);
  assert.equal((await call(U.campus, 'POST', '/rooms', { room_no: 'T-1', name: 'Dup', type: 'classroom', floor: 3, capacity: 30 })).status, 409);
  assert.equal((await call(U.campus, 'POST', '/rooms', { room_no: 'T-2', name: 'Bad', type: 'classroom', floor: 3, capacity: 0 })).status, 400);
  assert.equal((await call(U.campus, 'DELETE', `/rooms/${created.json.room.id}`)).status, 200);
});

test('module 3: hall booking, clash detection, approvals, cancellation', async () => {
  const hall = (await call(U.facCs, 'GET', '/rooms?q=SH-1')).json.rooms[0];
  const start = hrs(50), end = hrs(52);
  const a = await call(U.facCs, 'POST', '/bookings', { room_id: hall.id, purpose: 'Workshop on AI', start_at: start, end_at: end });
  assert.equal(a.status, 201);
  assert.equal(a.json.status, 'pending');
  const b = await call(U.facCom, 'POST', '/bookings', { room_id: hall.id, purpose: 'Commerce seminar', start_at: hrs(51), end_at: hrs(53) });
  assert.equal(b.status, 201, 'pending requests do not block each other');
  // Wrong department HOD cannot approve, own-department HOD can
  assert.equal((await call(U.hodCom, 'PATCH', `/bookings/${a.json.id}/decision`, { decision: 'approved' })).status, 403);
  assert.equal((await call(U.hodCs, 'PATCH', `/bookings/${a.json.id}/decision`, { decision: 'rejected' })).status, 400, 'rejection needs a reason');
  assert.equal((await call(U.hodCs, 'PATCH', `/bookings/${a.json.id}/decision`, { decision: 'approved' })).status, 200);
  assert.equal((await call(U.hodCs, 'PATCH', `/bookings/${a.json.id}/decision`, { decision: 'approved' })).status, 409, 'cannot decide twice');
  const clash = await call(U.hodCom, 'PATCH', `/bookings/${b.json.id}/decision`, { decision: 'approved' });
  assert.equal(clash.status, 409);
  assert.match(clash.json.error, /already booked/);
  const direct = await call(U.coord, 'POST', '/bookings', { room_id: hall.id, purpose: 'Rehearsal', start_at: hrs(50.5), end_at: hrs(51) });
  assert.equal(direct.status, 409, 'new request that clashes with an approved booking is refused');
  const avail = await call(U.facCs, 'GET', `/bookings/availability?room_id=${hall.id}&start_at=${encodeURIComponent(hrs(50.5))}&end_at=${encodeURIComponent(hrs(51))}`);
  assert.equal(avail.json.available, false);
  assert.equal((await call(U.facCs, 'POST', '/bookings', { room_id: hall.id, purpose: 'x', start_at: hrs(-5), end_at: hrs(-4) })).status, 400);
  assert.equal((await call(U.facCs, 'POST', '/bookings', { room_id: hall.id, purpose: 'Backwards', start_at: hrs(70), end_at: hrs(69) })).status, 400);
  assert.equal((await call(U.hodCom, 'PATCH', `/bookings/${b.json.id}/decision`, { decision: 'rejected', note: 'Hall taken' })).status, 200);
  const notif = (await call(U.facCom, 'GET', '/notifications')).json.notifications;
  assert.ok(notif.some((n) => n.title === 'Booking rejected'));
  assert.equal((await call(U.facCs, 'PATCH', `/bookings/${a.json.id}/cancel`)).status, 200);
  assert.equal((await call(U.facCs, 'PATCH', `/bookings/${a.json.id}/cancel`)).status, 409);
  const freed = await call(U.coord, 'POST', '/bookings', { room_id: hall.id, purpose: 'Rehearsal', start_at: hrs(50.5), end_at: hrs(51) });
  assert.equal(freed.status, 201, 'slot is free after cancellation');
});

test('module 4: gate pass with geo-fence, QR, scan, exit and return', async () => {
  const inside = { lat: 13.0827, lng: 80.2707 };
  const outside = { lat: 13.1, lng: 80.3 };
  const body = (extra) => ({ type: 'personal', reason: 'Doctor appointment', out_at: hrs(0.2), expected_return_at: hrs(4), ...extra });
  const out = await call(U.harini, 'POST', '/gatepasses', body(outside));
  assert.equal(out.status, 403);
  assert.match(out.json.error, /inside the campus/);
  assert.equal((await call(U.harini, 'POST', '/gatepasses', body({ ...inside, expected_return_at: hrs(-1) }))).status, 400);
  assert.equal((await call(U.harini, 'POST', '/gatepasses', { ...body(inside), lat: undefined })).status, 400);
  const ok = await call(U.harini, 'POST', '/gatepasses', body(inside));
  assert.equal(ok.status, 201);
  const id = ok.json.id;
  assert.equal((await call(U.harini, 'POST', '/gatepasses', body(inside))).status, 409, 'one open pass at a time');
  assert.equal((await call(U.harini, 'GET', `/gatepasses/${id}/qr`)).status, 409, 'no QR before approval');
  assert.equal((await call(U.facCs2, 'PATCH', `/gatepasses/${id}/decision`, { decision: 'approved' })).status, 403, 'not the mentor');
  assert.equal((await call(U.hodCom, 'PATCH', `/gatepasses/${id}/decision`, { decision: 'approved' })).status, 403, 'other department');
  assert.equal((await call(U.harini, 'PATCH', `/gatepasses/${id}/decision`, { decision: 'approved' })).status, 403, 'student cannot approve');
  assert.equal((await call(U.facCs, 'PATCH', `/gatepasses/${id}/decision`, { decision: 'approved' })).status, 200);
  const qr = (await call(U.harini, 'GET', `/gatepasses/${id}/qr`)).json;
  assert.match(qr.dataUrl, /^data:image\/png;base64,/);
  assert.equal((await call(U.anjali, 'GET', `/gatepasses/${id}/qr`)).status, 404, "another student cannot fetch the QR");
  const look = await call(U.security, 'GET', `/gatepasses/lookup/CAMPUSOPS:GP:${qr.code}`);
  assert.equal(look.status, 200);
  assert.equal(look.json.pass.roll_no, 'CS24001');
  assert.equal(look.json.verdict.action, 'exit');
  assert.equal((await call(U.security, 'GET', '/gatepasses/lookup/garbage')).status, 400);
  assert.equal((await call(U.harini, 'GET', `/gatepasses/lookup/${qr.code}`)).status, 403, 'students cannot use the scanner');
  const exit = await call(U.security, 'POST', `/gatepasses/${id}/exit`, inside);
  assert.equal(exit.status, 200);
  assert.equal(exit.json.geo_ok, true);
  assert.equal((await call(U.security, 'POST', `/gatepasses/${id}/exit`, inside)).status, 409, 'cannot exit twice');
  const outsideNow = (await call(U.security, 'GET', '/gatepasses?outside=true')).json.passes;
  assert.ok(outsideNow.some((p) => p.id === id));
  const ret = await call(U.security, 'POST', `/gatepasses/${id}/return`, outside);
  assert.equal(ret.status, 200);
  assert.equal(ret.json.geo_ok, false, 'scan outside the fence is flagged');
  const mine = (await call(U.harini, 'GET', '/gatepasses')).json.passes.find((p) => p.id === id);
  assert.equal(mine.status, 'returned');
  assert.ok(mine.exit_at && mine.return_at);
  const log = (await call(U.campus, 'GET', '/gatepasses/movements')).json.movements;
  assert.ok(log.some((m) => m.id === id));
  // a rejected pass needs a reason; cancelled passes cannot be used
  const second = await call(U.harini, 'POST', '/gatepasses', body(inside));
  assert.equal((await call(U.facCs, 'PATCH', `/gatepasses/${second.json.id}/decision`, { decision: 'rejected' })).status, 400);
  assert.equal((await call(U.harini, 'PATCH', `/gatepasses/${second.json.id}/cancel`)).status, 200);
  // geofence settings: only the super admin can move the boundary
  assert.equal((await call(U.admin, 'PUT', '/settings/geofence', { lat: 13.0827, lng: 80.2707, radius_m: 20 })).status, 400);
  assert.equal((await call(U.admin, 'PUT', '/settings/geofence', { lat: 13.0827, lng: 80.2707, radius_m: 300 })).status, 200);
});

test('module 5: events, approval creates venue booking, team registration, QR attendance, feedback, certificate', async () => {
  const lab = (await call(U.coord, 'GET', '/rooms?q=G-LAB2')).json.rooms[0];
  const ev = await call(U.coord, 'POST', '/events', {
    title: 'Hack Day', description: 'A one-day team hackathon for all students.', category: 'technical',
    start_at: hrs(1), end_at: hrs(5), room_id: lab.id, capacity: 6, is_team: true, team_min: 2, team_max: 3,
  });
  assert.equal(ev.status, 201);
  const id = ev.json.id;
  assert.equal((await call(U.harini, 'POST', `/events/${id}/register`, { team_name: 'Early' })).status, 409, 'drafts are not open');
  assert.equal((await call(U.coord, 'POST', `/events/${id}/submit`)).status, 200);
  assert.equal((await call(U.hodCom, 'PATCH', `/events/${id}/decision`, { decision: 'approved' })).status, 403);
  assert.equal((await call(U.coord, 'PATCH', `/events/${id}/decision`, { decision: 'approved' })).status, 403, 'organiser cannot approve own event');
  assert.equal((await call(U.hodCs, 'PATCH', `/events/${id}/decision`, { decision: 'approved' })).status, 200);
  const booking = (await call(U.campus, 'GET', '/bookings?scope=all&status=approved')).json.bookings.find((b) => b.event_id === id);
  assert.ok(booking, 'approving the event reserved the venue');
  assert.equal((await call(U.coord, 'POST', '/bookings', { room_id: lab.id, purpose: 'Clash', start_at: hrs(2), end_at: hrs(3) })).status, 409);
  assert.equal((await call(U.coord, 'PATCH', `/bookings/${booking.id}/cancel`)).status, 409, 'event bookings are cancelled through the event');

  const browse = (await call(U.harini, 'GET', '/events')).json.events;
  assert.ok(browse.some((e) => e.id === id));
  // team rules
  assert.equal((await call(U.harini, 'POST', `/events/${id}/register`, { team_name: 'Solo', member_roll_nos: [] })).status, 400, 'team too small');
  const unknown = await call(U.harini, 'POST', `/events/${id}/register`, { team_name: 'Ghosts', member_roll_nos: ['NOPE99'] });
  assert.equal(unknown.status, 400);
  const reg = await call(U.harini, 'POST', `/events/${id}/register`, { team_name: 'Byte Me', member_roll_nos: ['CS24002', 'CS24003'] });
  assert.equal(reg.status, 201);
  assert.equal(reg.json.registered, 3);
  assert.equal((await call(U.anjali, 'POST', `/events/${id}/register`, { team_name: 'Again', member_roll_nos: ['CS24004'] })).status, 409, 'already in a team');
  assert.equal((await call(U.esha, 'POST', `/events/${id}/register`, { team_name: 'Big', member_roll_nos: ['COM24002', 'COM24003', 'CS24005'] })).status, 400, 'team too large');
  assert.equal((await call(U.esha, 'POST', `/events/${id}/register`, { team_name: 'Cap', member_roll_nos: ['COM24002', 'COM24003'] })).status, 201);
  // capacity is 6, both teams used all of it
  assert.equal((await call(U.coord, 'GET', `/events/${id}/registrations`)).json.participants.length, 6);
  const chitra = await call('chitra@campus.test', 'POST', `/events/${id}/register`, { team_name: 'Late', member_roll_nos: ['CS24005'] });
  assert.equal(chitra.status, 409, 'event is full');
  assert.equal((await call(U.anjali, 'DELETE', `/events/${id}/register`)).status, 403, 'only the leader cancels a team');

  // QR attendance
  const mine = (await call(U.anjali, 'GET', '/events/my/registrations')).json.registrations[0];
  assert.equal(mine.team_name, 'Byte Me');
  const qr = await call(U.anjali, 'GET', `/events/registrations/${mine.registration_id}/qr`);
  assert.match(qr.json.dataUrl, /^data:image\/png/);
  const token = (await pool.query('SELECT qr_token FROM event_registrations WHERE id = $1', [mine.registration_id])).rows[0].qr_token;
  assert.equal((await call(U.harini, 'POST', '/events/attendance/scan', { token })).status, 403, 'students cannot scan');
  assert.equal((await call(U.hodCom, 'POST', '/events/attendance/scan', { token })).status, 403, 'other department HOD cannot scan');
  const scan = await call(U.coord, 'POST', '/events/attendance/scan', { token: `CAMPUSOPS:EV:${token}` });
  assert.equal(scan.status, 200);
  assert.equal(scan.json.already, false);
  assert.equal((await call(U.coord, 'POST', '/events/attendance/scan', { token })).json.already, true, 'second scan is idempotent');

  // feedback + certificate
  assert.equal((await call(U.harini, 'POST', `/events/${id}/feedback`, { rating: 5 })).status, 403, 'only attendees can leave feedback');
  assert.equal((await call(U.anjali, 'POST', `/events/${id}/feedback`, { rating: 9 })).status, 400);
  assert.equal((await call(U.anjali, 'POST', `/events/${id}/feedback`, { rating: 4, comment: 'Loved it' })).status, 200);
  const fb = (await call(U.coord, 'GET', `/events/${id}/feedback`)).json;
  assert.equal(fb.count, 1);
  assert.equal(fb.average, 4);
  assert.equal((await call(U.anjali, 'GET', `/events/${id}/certificate`)).status, 409, 'not before the event ends');
  await pool.query("UPDATE events SET start_at = now() - interval '5 hours', end_at = now() - interval '1 hour' WHERE id = $1", [id]);
  const cert = await call(U.anjali, 'GET', `/events/${id}/certificate`, undefined, true);
  assert.equal(cert.status, 200);
  assert.equal(cert.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await cert.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  assert.equal((await call(U.bhavana, 'GET', `/events/${id}/certificate`)).status, 403, 'no certificate without attendance');
  const csv = await call(U.coord, 'GET', `/events/${id}/registrations?format=csv`);
  assert.match(csv.text, /^Name,Roll no/);

  // reject path + cancel notifies
  const ev2 = await call(U.coord, 'POST', '/events', { title: 'Quiz Night', description: 'General knowledge quiz for everyone.', start_at: hrs(30), end_at: hrs(32), capacity: 50 });
  await call(U.coord, 'POST', `/events/${ev2.json.id}/submit`);
  assert.equal((await call(U.hodCs, 'PATCH', `/events/${ev2.json.id}/decision`, { decision: 'rejected' })).status, 400);
  assert.equal((await call(U.hodCs, 'PATCH', `/events/${ev2.json.id}/decision`, { decision: 'rejected', note: 'Clashes with exams' })).status, 200);
  assert.ok((await call(U.coord, 'GET', '/notifications')).json.notifications.some((n) => n.title === 'Event rejected'));
});

test('module 6: complaints with photo upload, routing, assignment, resolution, reports', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const form = (over = {}, file = png, type = 'image/png') => {
    const f = new FormData();
    const v = { title: 'Broken fan', description: 'The ceiling fan in the staff room is making a grinding noise.', category: 'electrical', priority: 'high', location: 'Staff room 2', ...over };
    for (const [k, val] of Object.entries(v)) f.append(k, val);
    if (file) f.append('photo', new Blob([file], { type }), 'photo.png');
    return f;
  };
  const made = await call(U.facCs, 'POST', '/complaints', form());
  assert.equal(made.status, 201);
  const id = made.json.id;
  const detail = (await call(U.facCs, 'GET', `/complaints/${id}`)).json;
  assert.ok(detail.complaint.photo_file, 'photo saved');
  assert.equal(detail.complaint.department_name, 'Electrical', 'category routes to the department');
  const photo = await call(U.elec, 'GET', `/files/${detail.complaint.photo_file}`, undefined, true);
  assert.equal(photo.status, 200);
  const noAuth = await fetch(`${base}/api/files/${detail.complaint.photo_file}`);
  assert.equal(noAuth.status, 401, 'photos need a login');
  assert.equal((await call(U.facCs, 'POST', '/complaints', form({}, Buffer.from('<?php echo 1; ?>'), 'image/png'))).status, 400, 'fake image rejected');
  assert.equal((await call(U.facCs, 'POST', '/complaints', form({}, Buffer.from('hello'), 'text/plain'))).status, 400, 'wrong type rejected');
  assert.equal((await call(U.facCs, 'POST', '/complaints', form({ title: 'x', category: 'magic' }))).status, 400);
  assert.equal((await call(U.facCs, 'POST', '/complaints', form({}, Buffer.alloc(4 * 1024 * 1024, 1)))).status, 400, 'too large');
  // visibility
  assert.ok((await call(U.elec, 'GET', '/complaints')).json.complaints.some((c) => c.id === id), 'electrician sees department queue');
  assert.ok(!(await call(U.plmb, 'GET', '/complaints')).json.complaints.some((c) => c.id === id), 'plumber does not');
  assert.equal((await call(U.plmb, 'GET', `/complaints/${id}`)).status, 404);
  assert.equal((await call(U.facCom, 'GET', `/complaints/${id}`)).status, 404, "other staff cannot read it");
  assert.equal((await call(U.hodCs, 'GET', `/complaints/${id}`)).status, 200, 'HOD sees own department complaints');
  // work
  assert.equal((await call(U.elec, 'PATCH', `/complaints/${id}/status`, { status: 'resolved' })).status, 400, 'resolution note required');
  assert.equal((await call(U.elec, 'PATCH', `/complaints/${id}/status`, { status: 'in_progress' })).status, 200);
  assert.equal((await call(U.elec, 'PATCH', `/complaints/${id}/status`, { status: 'closed' })).status, 403, 'worker cannot close');
  assert.equal((await call(U.elec, 'PATCH', `/complaints/${id}/status`, { status: 'resolved', note: 'Replaced the bearing' })).status, 200);
  assert.equal((await call(U.facCom, 'PATCH', `/complaints/${id}/status`, { status: 'closed' })).status, 404);
  assert.equal((await call(U.facCs, 'PATCH', `/complaints/${id}/status`, { status: 'closed' })).status, 200, 'raiser confirms');
  const done = (await call(U.facCs, 'GET', `/complaints/${id}`)).json;
  assert.equal(done.complaint.status, 'closed');
  assert.ok(done.updates.length >= 4);
  assert.ok((await call(U.facCs, 'GET', '/notifications')).json.notifications.some((n) => n.title === 'Complaint update'));
  // admin assignment
  const other = await call(U.facCom, 'POST', '/complaints', form({ title: 'Projector not working', category: 'other', priority: 'urgent' }, null));
  assert.equal(other.status, 201);
  const staff = (await call(U.campus, 'GET', '/maintenance-staff')).json.staff;
  const itStaff = staff.find((s) => s.department_name === 'IT Support');
  const itDept = (await call(U.campus, 'GET', '/departments')).json.departments.find((d) => d.code === 'ITS');
  assert.equal((await call(U.campus, 'PATCH', `/complaints/${other.json.id}/assign`, { department_id: itDept.id, assigned_to: staff.find((s) => s.department_name === 'Plumbing').id })).status, 400, 'staff must belong to the department');
  assert.equal((await call(U.campus, 'PATCH', `/complaints/${other.json.id}/assign`, { department_id: itDept.id, assigned_to: itStaff.id, priority: 'high' })).status, 200);
  assert.equal((await call(U.facCs, 'PATCH', `/complaints/${other.json.id}/assign`, { priority: 'low' })).status, 403);
  const assigned = (await call(U.campus, 'GET', `/complaints/${other.json.id}`)).json.complaint;
  assert.equal(assigned.status, 'assigned');
  assert.equal(assigned.priority, 'high');
  // reports
  const rep = await call(U.campus, 'GET', '/complaints/report');
  assert.equal(rep.status, 200);
  assert.ok(rep.json.by_status.length);
  assert.ok(rep.json.avg_resolution_hours !== undefined);
  assert.equal((await call(U.elec, 'GET', '/complaints/report')).status, 403);
  assert.match((await call(U.campus, 'GET', '/complaints/report?format=csv')).text, /^ID,Raised at,Title/);

  const studentComplaint = await call(U.harini, 'POST', '/complaints', form({
    title: 'Classroom projector not working',
    description: 'The projector in the classroom does not switch on at all.',
    location: 'Room 201',
  }, null));
  assert.equal(studentComplaint.status, 201);
  assert.ok((await call(U.harini, 'GET', '/complaints')).json.complaints.some((c) => c.id === studentComplaint.json.id));
  assert.ok(!(await call(U.anjali, 'GET', '/complaints')).json.complaints.some((c) => c.id === studentComplaint.json.id), 'other students do not see it in their list');
  assert.equal((await call(U.anjali, 'GET', `/complaints/${studentComplaint.json.id}`)).status, 404, 'other students cannot read it');
  assert.equal((await call(U.elec, 'GET', `/complaints/${studentComplaint.json.id}`)).status, 200, 'the assigned department can read it');
  assert.equal((await call(U.harini, 'PATCH', `/complaints/${studentComplaint.json.id}/assign`, { priority: 'low' })).status, 403);
  assert.equal((await call(U.harini, 'GET', '/complaints/report')).status, 403);
  assert.equal((await call(U.elec, 'PATCH', `/complaints/${studentComplaint.json.id}/status`, { status: 'resolved', note: 'Replaced the lamp' })).status, 200);
  assert.equal((await call(U.harini, 'PATCH', `/complaints/${studentComplaint.json.id}/status`, { status: 'closed' })).status, 200, 'student confirms the fix');
});

test('users and departments: admin management and validation', async () => {
  const dup = await call(U.admin, 'POST', '/users', { name: 'Dup', email: U.harini, password: 'Password@1', role: 'student', department_id: 1, roll_no: 'ZZ1' });
  assert.equal(dup.status, 409);
  const weak = await call(U.admin, 'POST', '/users', { name: 'Weak', email: 'weak@campus.test', password: 'short', role: 'faculty', department_id: 1 });
  assert.equal(weak.status, 400);
  assert.ok(weak.json.fields.password);
  const noRoll = await call(U.admin, 'POST', '/users', { name: 'No Roll', email: 'noroll@campus.test', password: 'Password@1', role: 'student', department_id: 1 });
  assert.equal(noRoll.status, 400);
  const made = await call(U.admin, 'POST', '/users', { name: 'New Guard', email: 'newguard@campus.test', password: 'Password@1', role: 'security' });
  assert.equal(made.status, 201);
  assert.equal((await call(U.admin, 'POST', `/users/${made.json.id}/reset-password`, { password: 'Another@123' })).status, 200);
  const relog = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'newguard@campus.test', password: 'Another@123' }) });
  assert.equal(relog.status, 200);
  assert.equal((await call(U.admin, 'PATCH', `/users/${made.json.id}`, { active: false })).status, 200);
  const disabled = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'newguard@campus.test', password: 'Another@123' }) });
  assert.equal(disabled.status, 401, 'disabled accounts cannot sign in');
  const me = (await call(U.admin, 'GET', '/auth/me')).json.user;
  assert.equal((await call(U.admin, 'PATCH', `/users/${me.id}`, { active: false })).status, 400, 'cannot disable yourself');
  // change password
  assert.equal((await call(U.gayathri, 'POST', '/auth/change-password', { current: 'wrong', next: 'Newpass@123' })).status, 400);
  assert.equal((await call(U.gayathri, 'POST', '/auth/change-password', { current: PASSWORD, next: 'abc' })).status, 400);
});

test('injection and malformed input are handled safely', async () => {
  const r = await call(U.security, 'GET', "/users/students?q=%27%3B%20DROP%20TABLE%20users%3B--");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.students, []);
  assert.equal((await call(U.facCs, 'GET', '/bookings?status=pending%27%20OR%201%3D1')).status, 200);
  assert.equal((await call(U.campus, 'GET', '/rooms?at=not-a-date')).status, 400);
  assert.equal((await call(U.campus, 'GET', '/files/..%2F..%2Fetc%2Fpasswd')).status, 404);
  const still = await pool.query('SELECT count(*) AS n FROM users');
  assert.ok(Number(still.rows[0].n) > 10, 'users table intact');
});
