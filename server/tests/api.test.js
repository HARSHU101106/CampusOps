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
  assert.equal(me.json.user.shift, 'shift_1');
  assert.equal(me.json.user.password_hash, undefined);
  const shiftTwoMe = await call(U.gayathri, 'GET', '/auth/me');
  assert.equal(shiftTwoMe.json.user.shift, 'shift_2');
  const hariniId = (await pool.query('SELECT id FROM users WHERE email = $1', ['student@sdnbvc.edu.in'])).rows[0].id;
  await pool.query('UPDATE users SET email = $1 WHERE id = $2', ['student@campus.test', hariniId]);
  try {
    const legacyAccount = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'student@sdnbvc.edu.in', password: PASSWORD }),
    });
    assert.equal(legacyAccount.status, 200);
    assert.equal((await legacyAccount.json()).user.email, 'student@campus.test');
  } finally {
    await pool.query('UPDATE users SET email = $1 WHERE id = $2', ['student@sdnbvc.edu.in', hariniId]);
  }
  const empty = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(empty.status, 400);
});

test('role-based access is enforced by the server', async () => {
  assert.equal((await call(U.harini, 'GET', '/users')).status, 403);
  assert.equal((await call(U.harini, 'POST', '/rooms', { room_no: 'X' })).status, 403);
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
  const inside = { lat: 12.9559, lng: 80.1452 }; // the seeded campus centre (Chromepet)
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
  assert.equal((await call(U.admin, 'PUT', '/settings/geofence', { lat: 12.9559, lng: 80.1452, radius_m: 20 })).status, 400);
  assert.equal((await call(U.admin, 'PUT', '/settings/geofence', { lat: 12.9559, lng: 80.1452, radius_m: 250 })).status, 200);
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

const uid = async (email) => (await pool.query('SELECT id FROM users WHERE email = $1', [email])).rows[0].id;

test('past records: the right people can still see history, and nobody else can', async () => {
  const harini = await uid(U.harini), gay = await uid(U.gayathri), sec = await uid(U.security);
  // a late arrival and a completed gate pass from 200 days ago
  await pool.query(`INSERT INTO latecomers (student_id, recorded_by, department_id, late_date, late_time, id_card_status) VALUES ($1,$2,(SELECT department_id FROM users WHERE id=$1), current_date - 200, '09:40', 'returned')`, [gay, sec]);
  await pool.query(
    `INSERT INTO gate_passes (student_id, type, reason, out_at, expected_return_at, status, qr_token, exit_at, return_at, exit_by, return_by)
     VALUES ($1,'personal','Old visit', now() - interval '200 days', now() - interval '200 days' + interval '4 hours', 'returned', 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
             now() - interval '200 days' + interval '10 minutes', now() - interval '200 days' + interval '3 hours', $2, $2)`, [harini, sec]);
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

  // security sees old late records and the old movement, with date filters, paging and CSV
  const late = (await call(U.security, 'GET', `/latecomers?from=${day(210)}&to=${day(190)}`)).json.records;
  assert.ok(late.some((r) => r.student_id === gay), 'security sees 200-day-old late record');
  const mv = await call(U.security, 'GET', `/gatepasses/movements?from=${day(201)}&to=${day(199)}&q=Harini`);
  assert.equal(mv.json.total, 1);
  assert.equal(mv.json.movements[0].reason, 'Old visit');
  assert.equal((await call(U.security, 'GET', `/gatepasses/movements?from=${day(100)}&to=${day(1)}&q=Harini`)).json.movements.filter((m) => m.reason === 'Old visit').length, 0, 'date filter excludes it');
  assert.equal((await call(U.security, 'GET', '/gatepasses/movements?status=returned&limit=1')).json.movements.length, 1, 'paging limit works');
  const csv = await call(U.security, 'GET', '/gatepasses/movements?format=csv');
  assert.equal(csv.status, 200);
  assert.match(csv.text, /^Student,Roll no/);
  assert.equal((await call(U.harini, 'GET', '/gatepasses/movements')).status, 403, 'students cannot read the movement log');
  assert.equal((await call(U.facCs, 'GET', '/gatepasses/movements')).status, 403, 'faculty cannot read the movement log');

  // each role sees exactly its own slice of the old gate pass
  const sees = async (who) => (await call(who, 'GET', '/gatepasses')).json.passes.some((p) => p.reason === 'Old visit');
  assert.equal(await sees(U.harini), true, 'student sees own old pass');
  assert.equal(await sees(U.anjali), false, 'other student does not');
  assert.equal(await sees(U.facCs), true, 'mentor sees it');
  assert.equal(await sees(U.facCs2), false, 'a different faculty does not');
  assert.equal(await sees(U.hodCs), true, 'HOD of the department sees it');
  assert.equal(await sees(U.hodCom), false, 'HOD of another department does not');
  assert.equal(await sees(U.campus), true, 'campus admin sees all');
  // old late record: department HOD yes, other no, the student yes
  assert.ok((await call(U.hodCom, 'GET', '/latecomers')).json.records.some((r) => r.student_id === gay));
  assert.ok(!(await call(U.hodCs, 'GET', '/latecomers')).json.records.some((r) => r.student_id === gay));
  assert.ok((await call(U.gayathri, 'GET', '/latecomers')).json.records.some((r) => r.late_date === day(200)));
  // audit log is readable by administrators only and cannot be edited through the API
  const audit = await call(U.admin, 'GET', '/audit?limit=5');
  assert.equal(audit.status, 200);
  assert.ok(audit.json.total > 0 && audit.json.entries.length <= 5);
  assert.equal((await call(U.facCs, 'GET', '/audit')).status, 403);
  assert.equal((await call(U.admin, 'DELETE', '/audit/1')).status, 404, 'no endpoint deletes audit rows');
  assert.equal((await call(U.admin, 'GET', '/system/overview')).json.counts.users > 10, true);
  assert.equal((await call(U.campus, 'GET', '/system/overview')).status, 403);
});

test('database upgrades safely: running migrations again keeps all data', async () => {
  const before = (await pool.query('SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM latecomers) l, (SELECT count(*) FROM gate_passes) g')).rows[0];
  const { migrate } = await import('../db/migrate.js');
  await migrate();
  await migrate();
  const after = (await pool.query('SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM latecomers) l, (SELECT count(*) FROM gate_passes) g')).rows[0];
  assert.deepEqual(after, before);
});

test('timetable: students see their class, HODs manage their department, clashes are refused', async () => {
  const mine = (await call(U.harini, 'GET', '/timetable')).json.slots;
  assert.ok(mine.length >= 20 && mine.every((s) => s.department_name === 'Computer Science' && s.year === 3), 'student sees only own department and year');
  const shiftTwo = (await call(U.gayathri, 'GET', '/timetable')).json.slots;
  assert.ok(shiftTwo.length > 0 && shiftTwo.every((s) => s.department_name === 'Business Administration (B.B.A.)' && s.year === 2 && s.shift === 'shift_2'), 'Shift II student sees the matching timetable');
  assert.equal((await call(U.esha, 'GET', '/timetable')).json.slots.every((s) => s.department_name === 'Commerce'), true);
  assert.ok((await call(U.facCs, 'GET', '/timetable?mine=true')).json.slots.every((s) => s.faculty_name === 'Prof. Kavitha S'));
  assert.equal((await call(U.hodCs, 'GET', '/timetable?department_id=2&year=3')).status, 200);
  assert.equal((await call(U.elec, 'GET', '/timetable')).status, 403);
  const cs = (await call(U.hodCs, 'GET', '/departments')).json.departments.find((d) => d.code === 'CS').id;
  const com = (await call(U.hodCs, 'GET', '/departments')).json.departments.find((d) => d.code === 'COM').id;
  const room = (await call(U.hodCs, 'GET', '/rooms?q=SH-2')).json.rooms[0].id;
  const faculty = (await call(U.hodCs, 'GET', '/users?role=faculty')).json.users.find((u) => u.email === U.facCs2).id;
  const slot = { department_id: cs, year: 4, weekday: 6, start_time: '09:00', end_time: '10:00', subject: 'Project Work', faculty_id: faculty, room_id: room };
  const ok = await call(U.hodCs, 'POST', '/timetable', slot);
  assert.equal(ok.status, 201);
  assert.equal((await call(U.hodCs, 'POST', '/timetable', { ...slot, faculty_id: null, room_id: null })).status, 409, 'same class twice');
  assert.equal((await call(U.hodCs, 'POST', '/timetable', { ...slot, year: 2, faculty_id: null })).status, 409, 'room double-booked');
  assert.equal((await call(U.hodCs, 'POST', '/timetable', { ...slot, year: 2, room_id: null })).status, 409, 'teacher double-booked');
  assert.equal((await call(U.hodCs, 'POST', '/timetable', { ...slot, start_time: '10:00', end_time: '10:00' })).status, 400, 'end must be after start');
  assert.equal((await call(U.hodCom, 'POST', '/timetable', { ...slot, weekday: 5 })).status, 403, 'other department HOD cannot edit');
  assert.equal((await call(U.harini, 'POST', '/timetable', slot)).status, 403);
  assert.equal((await call(U.hodCs, 'PATCH', `/timetable/${ok.json.id}`, { subject: 'Capstone Project' })).status, 200);
  // the timetable feeds room availability: Seminar Hall 2 is used on Saturday 09:30 IST
  const d = new Date(); d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7 || 7));
  const at = new Date(`${d.toISOString().slice(0, 10)}T04:00:00Z`).toISOString(); // 09:30 IST
  const rooms = (await call(U.harini, 'GET', `/rooms?at=${encodeURIComponent(at)}`)).json.rooms;
  assert.equal(rooms.find((r) => r.room_no === 'SH-2').status, 'occupied');
  assert.equal(rooms.find((r) => r.room_no === 'SH-2').busy_reason, 'Capstone Project');
  assert.equal((await call(U.hodCs, 'DELETE', `/timetable/${ok.json.id}`)).status, 200);
  assert.equal((await call(U.hodCom, 'DELETE', '/timetable/1')).status, 403);
  assert.equal(typeof com, 'number');
});

test('groups: members only, students add students, moderators can review, sole admin cannot leave', async () => {
  const find = async (who, q) => (await call(who, 'GET', `/directory?q=${q}`)).json.people[0];
  const anjali = await find(U.facCs, 'Anjali'), bhavana = await find(U.facCs, 'Bhavana'), fac2 = await find(U.facCs, 'Lakshmi');
  const g = await call(U.facCs, 'POST', '/groups', { name: 'Project Team', description: 'Final year project', kind: 'project', member_ids: [anjali.id, fac2.id] });
  assert.equal(g.status, 201);
  const id = g.json.id;
  assert.ok((await call(U.anjali, 'GET', '/groups')).json.groups.some((x) => x.id === id), 'added student sees the group');
  assert.ok(!(await call(U.bhavana, 'GET', '/groups')).json.groups.some((x) => x.id === id), 'non-member does not');
  assert.equal((await call(U.bhavana, 'GET', `/groups/${id}`)).status, 404);
  assert.equal((await call(U.bhavana, 'POST', `/groups/${id}/messages`, { body: 'hi' })).status, 404);
  assert.ok((await call(U.anjali, 'GET', '/notifications')).json.notifications.some((n) => n.title.startsWith('Added to group')));
  assert.equal((await call(U.anjali, 'POST', `/groups/${id}/messages`, { body: 'Hello team' })).status, 201);
  assert.equal((await call(U.anjali, 'POST', `/groups/${id}/messages`, { body: '   ' })).status, 400);
  const msgs = (await call(U.facCs, 'GET', `/groups/${id}/messages`)).json.messages;
  assert.equal(msgs.length, 1);
  assert.equal(msgs[0].user_name, 'Anjali M');
  assert.equal((await call(U.anjali, 'GET', `/groups/${id}/messages?after=${msgs[0].id}`)).json.messages.length, 0, 'polling returns only new messages');
  // students: can add students, cannot add staff, cannot create staff groups
  assert.equal((await call(U.anjali, 'POST', `/groups/${id}/members`, { user_ids: [bhavana.id] })).status, 403, 'plain members cannot add people');
  assert.equal((await call(U.facCs, 'POST', `/groups/${id}/members`, { user_ids: [bhavana.id] })).status, 200);
  const sg = await call(U.harini, 'POST', '/groups', { name: 'Study circle', kind: 'custom', member_ids: [anjali.id] });
  assert.equal(sg.status, 201);
  assert.equal((await call(U.harini, 'POST', '/groups', { name: 'With staff', member_ids: [fac2.id] })).status, 403, 'students cannot add staff');
  assert.equal((await call(U.harini, 'POST', '/groups', { name: 'Staff only', kind: 'staff' })).status, 403);
  assert.equal((await call(U.harini, 'GET', '/directory?q=Lakshmi')).json.people.length, 0, 'students do not find staff in the picker');
  assert.equal((await call(U.elec, 'POST', '/groups', { name: 'Nope' })).status, 403);
  // moderation: campus admin can read and remove, but is told to join to post
  const mod = await call(U.campus, 'GET', '/groups?all=true');
  assert.ok(mod.json.groups.some((x) => x.id === id));
  assert.equal((await call(U.campus, 'GET', `/groups/${id}/messages`)).status, 200);
  assert.equal((await call(U.campus, 'POST', `/groups/${id}/messages`, { body: 'x' })).status, 403);
  assert.equal((await call(U.hodCom, 'GET', '/groups?all=true')).json.groups.some((x) => x.id === id), false, 'only moderators get all=true');
  assert.equal((await call(U.bhavana, 'DELETE', `/groups/${id}/messages/${msgs[0].id}`)).status, 403, 'members delete only their own');
  assert.equal((await call(U.campus, 'DELETE', `/groups/${id}/messages/${msgs[0].id}`)).status, 200);
  assert.equal((await pool.query('SELECT count(*) AS n FROM group_messages WHERE id = $1 AND deleted_at IS NOT NULL', [msgs[0].id])).rows[0].n, 1, 'deleted messages are hidden, not erased');
  // sole admin cannot leave, then can after promoting someone
  const me = (await call(U.facCs, 'GET', '/auth/me')).json.user.id;
  assert.equal((await call(U.facCs, 'DELETE', `/groups/${id}/members/${me}`)).status, 409);
  assert.equal((await call(U.facCs, 'PATCH', `/groups/${id}/members/${anjali.id}`, { role: 'admin' })).status, 200);
  assert.equal((await call(U.facCs, 'DELETE', `/groups/${id}/members/${me}`)).status, 200);
  assert.equal((await call(U.anjali, 'DELETE', `/groups/${id}`)).status, 200, 'archived');
  assert.ok(!(await call(U.anjali, 'GET', '/groups')).json.groups.some((x) => x.id === id));
});

test('results: draft marks stay private until published, then students see only their own', async () => {
  const made = await call(U.facCs, 'POST', '/assessments', { title: 'Quiz 1', subject: 'Cloud Computing', year: 3, semester: 5, max_marks: 20, pass_marks: 8 });
  assert.equal(made.status, 201);
  const id = made.json.id;
  assert.equal((await call(U.harini, 'POST', '/assessments', { title: 'x', subject: 'y', year: 3, max_marks: 10 })).status, 403, 'students cannot create');
  assert.equal((await call(U.facCs, 'POST', '/assessments', { title: 'Bad', subject: 'y', year: 3, max_marks: 10, pass_marks: 50 })).status, 400);
  const detail = (await call(U.facCs, 'GET', `/assessments/${id}`)).json;
  assert.equal(detail.students.length, 3, 'roster is the 3 students of Computer Science year 3');
  const [s1, s2, s3] = detail.students;
  assert.equal((await call(U.facCs, 'PUT', `/assessments/${id}/scores`, { scores: [{ student_id: s1.student_id, marks: 25 }] })).status, 400, 'above maximum');
  assert.equal((await call(U.facCs, 'PUT', `/assessments/${id}/scores`, { scores: [{ student_id: 999999, marks: 5 }] })).status, 400, 'not in this class');
  assert.equal((await call(U.facCs, 'PUT', `/assessments/${id}/scores`, { scores: [{ student_id: s1.student_id, marks: 18 }, { student_id: s2.student_id, marks: 6 }] })).status, 200);
  assert.equal((await call(U.facCs, 'POST', `/assessments/${id}/publish`, {})).status, 409, 'incomplete marks need confirmation');
  assert.equal((await call(U.facCs, 'PUT', `/assessments/${id}/scores`, { scores: [{ student_id: s3.student_id, absent: true }] })).status, 200);
  // other staff cannot read or change it
  assert.equal((await call(U.facCs2, 'GET', `/assessments/${id}`)).status, 404);
  assert.equal((await call(U.facCom, 'PUT', `/assessments/${id}/scores`, { scores: [] })).status, 403);
  assert.equal((await call(U.hodCom, 'GET', `/assessments/${id}`)).status, 404, 'other department HOD');
  assert.equal((await call(U.hodCs, 'GET', `/assessments/${id}`)).status, 200);
  assert.equal((await call(U.campus, 'GET', `/assessments/${id}`)).status, 200, 'campus admin can read');
  // before publishing, students do not see it
  const before = (await call(U.harini, 'GET', '/my-results')).json.results;
  assert.ok(!before.some((r) => r.subject === 'Cloud Computing'));
  assert.equal((await call(U.harini, 'GET', `/assessments/${id}`)).status, 403);
  assert.equal((await call(U.facCs, 'POST', `/assessments/${id}/publish`, {})).status, 200);
  assert.equal((await call(U.facCs, 'PUT', `/assessments/${id}/scores`, { scores: [{ student_id: s1.student_id, marks: 19 }] })).status, 409, 'locked while published');
  const mine = (await call(U.harini, 'GET', '/my-results')).json;
  const row = mine.results.find((r) => r.subject === 'Cloud Computing');
  assert.equal(row.marks, 18);
  assert.equal(row.percentage, 90);
  assert.equal(row.outcome, 'pass');
  assert.ok(mine.summary.percentage > 0 && mine.results.some((r) => r.subject === 'Machine Learning'), 'sees the seeded published result too');
  assert.equal((await call(U.bhavana, 'GET', '/my-results')).json.results.find((r) => r.subject === 'Cloud Computing').outcome, 'absent');
  assert.equal((await call(U.anjali, 'GET', '/my-results')).json.results.find((r) => r.subject === 'Cloud Computing').outcome, 'fail');
  assert.equal((await call(U.esha, 'GET', '/my-results')).json.results.some((r) => r.subject === 'Cloud Computing'), false, 'another department never sees it');
  assert.ok((await call(U.harini, 'GET', '/notifications')).json.notifications.some((n) => n.title === 'Result published'));
  assert.equal((await call(U.facCs, 'GET', '/my-results')).status, 403);
  assert.match((await call(U.facCs, 'GET', `/assessments/${id}/export.csv`)).text, /^Roll no,Name,Marks/);
  assert.equal((await call(U.facCs, 'DELETE', `/assessments/${id}`)).status, 409, 'published cannot be deleted');
  assert.equal((await call(U.hodCs, 'POST', `/assessments/${id}/unpublish`)).status, 200, 'HOD can unpublish');
  assert.ok(!(await call(U.harini, 'GET', '/my-results')).json.results.some((r) => r.subject === 'Cloud Computing'), 'hidden again');
  assert.equal((await call(U.facCs, 'DELETE', `/assessments/${id}`)).status, 200);
  assert.ok((await call(U.facCs2, 'GET', '/assessments')).json.assessments.every((a) => a.created_by_name === 'Prof. Lakshmi N'), 'faculty list only own work');
});

test('notice board: audience rules are respected', async () => {
  const post = (who, body) => call(who, 'POST', '/announcements', body);
  assert.equal((await post(U.harini, { title: 'Hi', body: 'Hello everyone', audience: 'all' })).status, 403);
  assert.equal((await post(U.facCs, { title: 'Hi', body: 'Hello everyone', audience: 'all' })).status, 403);
  assert.equal((await post(U.campus, { title: 'Exam hall rules', body: 'Carry your ID card.', audience: 'students', pinned: true })).status, 201);
  assert.equal((await post(U.campus, { title: 'Staff meeting', body: 'Friday at 3 pm in the seminar hall.', audience: 'staff' })).status, 201);
  assert.equal((await post(U.hodCs, { title: 'Everyone', body: 'Not allowed for an HOD', audience: 'all' })).status, 403);
  assert.equal((await post(U.hodCs, { title: 'CS lab timings', body: 'Lab is open until 5 pm.', audience: 'department' })).status, 201);
  assert.equal((await post(U.campus, { title: 'Old notice', body: 'Expired already', audience: 'all', expires_at: new Date(Date.now() - 3600000).toISOString() })).status, 201);
  const titles = async (who) => (await call(who, 'GET', '/announcements')).json.announcements.map((n) => n.title);
  const st = await titles(U.harini);
  assert.ok(st.includes('Exam hall rules') && st.includes('CS lab timings') && !st.includes('Staff meeting') && !st.includes('Old notice'));
  assert.ok(st.indexOf('Exam hall rules') < st.indexOf('CS lab timings') && st.indexOf('Welcome to CampusOps') < st.indexOf('CS lab timings'), 'pinned notices come before unpinned ones');
  assert.ok(!(await titles(U.esha)).includes('CS lab timings'), 'another department does not see it');
  const staff = await titles(U.facCs);
  assert.ok(staff.includes('Staff meeting') && !staff.includes('Exam hall rules'));
  assert.ok((await call(U.harini, 'GET', '/notifications')).json.notifications.some((n) => n.title === 'Notice: Exam hall rules'));
  assert.ok(!(await call(U.facCs, 'GET', '/notifications')).json.notifications.some((n) => n.title === 'Notice: Exam hall rules'));
  assert.ok((await call(U.harini, 'GET', '/dashboard')).json.data.announcements.length > 0, 'shown on the dashboard');
  const mine = (await call(U.hodCs, 'GET', '/announcements')).json.announcements.find((n) => n.title === 'CS lab timings');
  assert.equal((await call(U.hodCom, 'DELETE', `/announcements/${mine.id}`)).status, 403);
  assert.equal((await call(U.hodCs, 'DELETE', `/announcements/${mine.id}`)).status, 200);
});

test('students can raise and follow their own complaints', async () => {
  const form = (title) => { const f = new FormData(); f.append('title', title); f.append('description', 'The projector in the classroom does not switch on at all.'); f.append('category', 'it'); f.append('priority', 'high'); f.append('location', 'Room 201'); return f; };
  const made = await call(U.harini, 'POST', '/complaints', form('Projector dead in 201'));
  assert.equal(made.status, 201);
  assert.ok((await call(U.harini, 'GET', '/complaints')).json.complaints.some((c) => c.id === made.json.id));
  assert.ok(!(await call(U.anjali, 'GET', '/complaints')).json.complaints.some((c) => c.id === made.json.id), 'other students cannot see it');
  assert.equal((await call(U.anjali, 'GET', `/complaints/${made.json.id}`)).status, 404);
  assert.equal((await call('it@campus.test', 'GET', `/complaints/${made.json.id}`)).status, 200, 'the IT department sees it');
  assert.equal((await call(U.harini, 'PATCH', `/complaints/${made.json.id}/assign`, { priority: 'low' })).status, 403);
  assert.equal((await call(U.harini, 'GET', '/complaints/report')).status, 403);
  await call('it@campus.test', 'PATCH', `/complaints/${made.json.id}/status`, { status: 'resolved', note: 'Replaced the lamp' });
  assert.equal((await call(U.harini, 'PATCH', `/complaints/${made.json.id}/status`, { status: 'closed' })).status, 200, 'the student confirms the fix');
});
