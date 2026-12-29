-- CampusOps database schema (PostgreSQL 13+)
CREATE TABLE IF NOT EXISTS departments (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,
  code TEXT UNIQUE NOT NULL,
  kind TEXT NOT NULL DEFAULT 'academic' CHECK (kind IN ('academic','service'))
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('super_admin','campus_admin','hod','faculty','student','security','maintenance','event_coordinator')),
  department_id INT REFERENCES departments(id),
  roll_no TEXT UNIQUE,
  year INT,
  mentor_id INT REFERENCES users(id),
  phone TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_dept ON users(department_id);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- Module 1: latecomers
CREATE TABLE IF NOT EXISTS latecomers (
  id SERIAL PRIMARY KEY,
  student_id INT NOT NULL REFERENCES users(id),
  recorded_by INT NOT NULL REFERENCES users(id),
  department_id INT REFERENCES departments(id),
  late_date DATE NOT NULL,
  late_time TIME NOT NULL,
  reason TEXT,
  id_card_status TEXT NOT NULL DEFAULT 'not_collected' CHECK (id_card_status IN ('not_collected','collected','returned')),
  collected_at TIMESTAMPTZ,
  returned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_late_student_date ON latecomers(student_id, late_date);

-- Module 2: classrooms
CREATE TABLE IF NOT EXISTS rooms (
  id SERIAL PRIMARY KEY,
  room_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('classroom','lab','seminar_hall','auditorium')),
  floor INT NOT NULL DEFAULT 0,
  capacity INT NOT NULL CHECK (capacity > 0),
  facilities TEXT[] NOT NULL DEFAULT '{}',
  bookable BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Regular weekly timetable (weekday: 0 = Sunday)
CREATE TABLE IF NOT EXISTS room_schedule (
  id SERIAL PRIMARY KEY,
  room_id INT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  weekday INT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  label TEXT NOT NULL
);

-- Module 3: hall booking (also used by events)
CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  room_id INT NOT NULL REFERENCES rooms(id),
  requester_id INT NOT NULL REFERENCES users(id),
  purpose TEXT NOT NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  approver_id INT REFERENCES users(id),
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  event_id INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS idx_bookings_room_time ON bookings(room_id, start_at, end_at);

-- Module 4: gate pass
CREATE TABLE IF NOT EXISTS gate_passes (
  id SERIAL PRIMARY KEY,
  student_id INT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('personal','on_duty')),
  reason TEXT NOT NULL,
  out_at TIMESTAMPTZ NOT NULL,
  expected_return_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled','exited','returned')),
  approver_id INT REFERENCES users(id),
  decision_note TEXT,
  decided_at TIMESTAMPTZ,
  qr_token TEXT UNIQUE NOT NULL,
  apply_lat DOUBLE PRECISION,
  apply_lng DOUBLE PRECISION,
  exit_at TIMESTAMPTZ,
  exit_by INT REFERENCES users(id),
  exit_lat DOUBLE PRECISION,
  exit_lng DOUBLE PRECISION,
  exit_geo_ok BOOLEAN,
  return_at TIMESTAMPTZ,
  return_by INT REFERENCES users(id),
  return_lat DOUBLE PRECISION,
  return_lng DOUBLE PRECISION,
  return_geo_ok BOOLEAN,
  overdue_notified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expected_return_at > out_at)
);
CREATE INDEX IF NOT EXISTS idx_gp_student ON gate_passes(student_id, status);

-- Module 5: events
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  organizer_id INT NOT NULL REFERENCES users(id),
  department_id INT REFERENCES departments(id),
  room_id INT REFERENCES rooms(id),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  capacity INT NOT NULL DEFAULT 100 CHECK (capacity > 0),
  is_team BOOLEAN NOT NULL DEFAULT FALSE,
  team_min INT NOT NULL DEFAULT 2,
  team_max INT NOT NULL DEFAULT 4,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending','approved','rejected','cancelled')),
  approver_id INT REFERENCES users(id),
  decision_note TEXT,
  booking_id INT REFERENCES bookings(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);

CREATE TABLE IF NOT EXISTS teams (
  id SERIAL PRIMARY KEY,
  event_id INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  leader_id INT NOT NULL REFERENCES users(id),
  UNIQUE (event_id, name)
);

CREATE TABLE IF NOT EXISTS event_registrations (
  id SERIAL PRIMARY KEY,
  event_id INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  team_id INT REFERENCES teams(id) ON DELETE SET NULL,
  qr_token TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','cancelled')),
  attended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS event_feedback (
  id SERIAL PRIMARY KEY,
  event_id INT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS certificates (
  id SERIAL PRIMARY KEY,
  registration_id INT UNIQUE NOT NULL REFERENCES event_registrations(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Module 6: complaints
CREATE TABLE IF NOT EXISTS complaints (
  id SERIAL PRIMARY KEY,
  raised_by INT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('electrical','plumbing','housekeeping','it','civil','other')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  location TEXT,
  department_id INT REFERENCES departments(id),
  assigned_to INT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','assigned','in_progress','resolved','closed')),
  photo_file TEXT,
  resolution_note TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status, priority);

CREATE TABLE IF NOT EXISTS complaint_updates (
  id SERIAL PRIMARY KEY,
  complaint_id INT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Shared
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id),
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INT,
  meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- =====================================================================
-- Version 2 additions (all idempotent, safe to run on a live database)
-- =====================================================================

-- Weekly class timetable: per department and year
CREATE TABLE IF NOT EXISTS timetable_slots (
  id SERIAL PRIMARY KEY,
  department_id INT NOT NULL REFERENCES departments(id),
  year INT NOT NULL CHECK (year BETWEEN 1 AND 6),
  weekday INT NOT NULL CHECK (weekday BETWEEN 1 AND 6),   -- 1 = Monday ... 6 = Saturday
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  subject TEXT NOT NULL,
  faculty_id INT REFERENCES users(id),
  room_id INT REFERENCES rooms(id),
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_tt_class ON timetable_slots(department_id, year, weekday);
CREATE INDEX IF NOT EXISTS idx_tt_faculty ON timetable_slots(faculty_id, weekday);
CREATE INDEX IF NOT EXISTS idx_tt_room ON timetable_slots(room_id, weekday);

-- Groups among students and staff, with a message board
CREATE TABLE IF NOT EXISTS campus_groups (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  kind TEXT NOT NULL DEFAULT 'custom' CHECK (kind IN ('class','club','project','staff','custom')),
  created_by INT NOT NULL REFERENCES users(id),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS group_members (
  group_id INT NOT NULL REFERENCES campus_groups(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_gm_user ON group_members(user_id);
CREATE TABLE IF NOT EXISTS group_messages (
  id SERIAL PRIMARY KEY,
  group_id INT NOT NULL REFERENCES campus_groups(id) ON DELETE CASCADE,
  user_id INT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ,          -- messages are hidden, never erased, so moderation history survives
  deleted_by INT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_msg_group ON group_messages(group_id, id);

-- Results and scores
CREATE TABLE IF NOT EXISTS assessments (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  department_id INT NOT NULL REFERENCES departments(id),
  year INT NOT NULL CHECK (year BETWEEN 1 AND 6),
  semester INT CHECK (semester BETWEEN 1 AND 12),
  max_marks NUMERIC(6,2) NOT NULL CHECK (max_marks > 0),
  pass_marks NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (pass_marks >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_by INT NOT NULL REFERENCES users(id),
  published_at TIMESTAMPTZ,
  published_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (pass_marks <= max_marks)
);
CREATE INDEX IF NOT EXISTS idx_assess_class ON assessments(department_id, year, status);
CREATE TABLE IF NOT EXISTS assessment_scores (
  assessment_id INT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id INT NOT NULL REFERENCES users(id),
  marks NUMERIC(6,2) CHECK (marks >= 0),
  absent BOOLEAN NOT NULL DEFAULT FALSE,
  remarks TEXT,
  updated_by INT REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (assessment_id, student_id),
  CHECK (NOT absent OR marks IS NULL)
);
CREATE INDEX IF NOT EXISTS idx_scores_student ON assessment_scores(student_id);

-- Notice board
CREATE TABLE IF NOT EXISTS announcements (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all','students','staff','department')),
  department_id INT REFERENCES departments(id),
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INT NOT NULL REFERENCES users(id),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ann_created ON announcements(created_at DESC);

-- Faster history searches
CREATE INDEX IF NOT EXISTS idx_gp_exit ON gate_passes(exit_at DESC) WHERE exit_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_late_date ON latecomers(late_date DESC);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

-- =====================================================================
-- Version 3 additions: SDNB Vaishnav College for Women (Autonomous)
-- Blocks, Shifts (Aided / Shift I / Shift II), Hosteller & Campus Zones
-- All statements are idempotent and safe to run on a live database.
-- =====================================================================

ALTER TABLE departments ADD COLUMN IF NOT EXISTS shift TEXT NOT NULL DEFAULT 'all';
ALTER TABLE departments DROP CONSTRAINT IF EXISTS departments_shift_check;
ALTER TABLE departments ADD CONSTRAINT departments_shift_check CHECK (shift IN ('aided','shift_1','shift_2','all'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS shift TEXT NOT NULL DEFAULT 'shift_1';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_shift_check;
ALTER TABLE users ADD CONSTRAINT users_shift_check CHECK (shift IN ('aided','shift_1','shift_2','all'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_hosteller BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS block TEXT NOT NULL DEFAULT 'Golden Jubilee Block';
ALTER TABLE rooms DROP CONSTRAINT IF EXISTS rooms_type_check;
ALTER TABLE rooms ADD CONSTRAINT rooms_type_check CHECK (type IN ('classroom','lab','seminar_hall','auditorium','library','sports','hostel'));
CREATE INDEX IF NOT EXISTS idx_rooms_block ON rooms(block, floor, room_no);

ALTER TABLE latecomers ADD COLUMN IF NOT EXISTS shift TEXT;
ALTER TABLE latecomers DROP CONSTRAINT IF EXISTS latecomers_shift_check;
ALTER TABLE latecomers ADD CONSTRAINT latecomers_shift_check CHECK (shift IS NULL OR shift IN ('aided','shift_1','shift_2'));
ALTER TABLE latecomers ADD COLUMN IF NOT EXISTS gate_name TEXT NOT NULL DEFAULT 'Main Gate';

ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS shift TEXT;
ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS is_hosteller BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE gate_passes ADD COLUMN IF NOT EXISTS gate_name TEXT NOT NULL DEFAULT 'Main Gate';

ALTER TABLE complaints ADD COLUMN IF NOT EXISTS block TEXT;
ALTER TABLE complaints DROP CONSTRAINT IF EXISTS complaints_category_check;
ALTER TABLE complaints ADD CONSTRAINT complaints_category_check CHECK (category IN ('electrical','plumbing','housekeeping','it','civil','hostel','library','sports','other'));

ALTER TABLE timetable_slots ADD COLUMN IF NOT EXISTS shift TEXT NOT NULL DEFAULT 'shift_1';
ALTER TABLE timetable_slots DROP CONSTRAINT IF EXISTS timetable_slots_shift_check;
ALTER TABLE timetable_slots ADD CONSTRAINT timetable_slots_shift_check CHECK (shift IN ('aided','shift_1','shift_2'));
CREATE INDEX IF NOT EXISTS idx_tt_shift ON timetable_slots(department_id, shift, year, weekday);
