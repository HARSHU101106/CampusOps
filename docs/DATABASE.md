# Database design

PostgreSQL. The full definition is in `server/db/schema.sql` (see the table list below). The server applies it automatically on start; `npm run db:setup` also loads demo data into an empty database.

## ER diagram

Render this with any Mermaid viewer (GitHub, VS Code "Markdown Preview Mermaid Support", https://mermaid.live).

```mermaid
erDiagram
  DEPARTMENTS ||--o{ USERS : has
  USERS ||--o{ USERS : "mentors (mentor_id)"
  USERS ||--o{ LATECOMERS : "is late (student_id)"
  USERS ||--o{ LATECOMERS : "records (recorded_by)"
  DEPARTMENTS ||--o{ LATECOMERS : "department of student"
  ROOMS ||--o{ ROOM_SCHEDULE : "weekly timetable"
  ROOMS ||--o{ BOOKINGS : reserved
  USERS ||--o{ BOOKINGS : requests
  USERS ||--o{ GATE_PASSES : "applies (student_id)"
  USERS ||--o{ EVENTS : organises
  ROOMS ||--o{ EVENTS : "venue"
  EVENTS ||--o| BOOKINGS : "reserves venue"
  EVENTS ||--o{ TEAMS : has
  EVENTS ||--o{ EVENT_REGISTRATIONS : has
  TEAMS ||--o{ EVENT_REGISTRATIONS : groups
  USERS ||--o{ EVENT_REGISTRATIONS : joins
  EVENT_REGISTRATIONS ||--o| CERTIFICATES : earns
  EVENTS ||--o{ EVENT_FEEDBACK : receives
  USERS ||--o{ EVENT_FEEDBACK : gives
  USERS ||--o{ COMPLAINTS : "raises (raised_by)"
  USERS ||--o{ COMPLAINTS : "works on (assigned_to)"
  DEPARTMENTS ||--o{ COMPLAINTS : "assigned department"
  COMPLAINTS ||--o{ COMPLAINT_UPDATES : "progress log"
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUDIT_LOGS : performs
  DEPARTMENTS ||--o{ TIMETABLE_SLOTS : "class timetable"
  USERS ||--o{ TIMETABLE_SLOTS : teaches
  ROOMS ||--o{ TIMETABLE_SLOTS : "used for"
  USERS ||--o{ CAMPUS_GROUPS : creates
  CAMPUS_GROUPS ||--o{ GROUP_MEMBERS : has
  USERS ||--o{ GROUP_MEMBERS : joins
  CAMPUS_GROUPS ||--o{ GROUP_MESSAGES : contains
  DEPARTMENTS ||--o{ ASSESSMENTS : "class of"
  ASSESSMENTS ||--o{ ASSESSMENT_SCORES : has
  USERS ||--o{ ASSESSMENT_SCORES : "scored (student_id)"
  USERS ||--o{ ANNOUNCEMENTS : posts

  DEPARTMENTS { int id PK  text name  text code  text kind "academic or service" }
  USERS { int id PK  text name  text email UK  text password_hash  text role  int department_id FK  text roll_no UK  int year  int mentor_id FK  bool active }
  LATECOMERS { int id PK  int student_id FK  int recorded_by FK  date late_date  time late_time  text id_card_status "not_collected, collected, returned" }
  ROOMS { int id PK  text room_no UK  text type  int floor  int capacity  text_array facilities  bool bookable }
  ROOM_SCHEDULE { int id PK  int room_id FK  int weekday  time start_time  time end_time  text label }
  BOOKINGS { int id PK  int room_id FK  int requester_id FK  timestamptz start_at  timestamptz end_at  text status  int event_id }
  GATE_PASSES { int id PK  int student_id FK  text type "personal or on_duty"  timestamptz out_at  timestamptz expected_return_at  text status  text qr_token UK  timestamptz exit_at  timestamptz return_at  bool exit_geo_ok }
  EVENTS { int id PK  text title  int organizer_id FK  int room_id FK  timestamptz start_at  timestamptz end_at  int capacity  bool is_team  text status  int booking_id FK }
  TEAMS { int id PK  int event_id FK  text name  int leader_id FK }
  EVENT_REGISTRATIONS { int id PK  int event_id FK  int user_id FK  int team_id FK  text qr_token UK  timestamptz attended_at }
  EVENT_FEEDBACK { int id PK  int event_id FK  int user_id FK  int rating }
  CERTIFICATES { int id PK  int registration_id FK  text code UK }
  COMPLAINTS { int id PK  int raised_by FK  text category  text priority  text status  int department_id FK  int assigned_to FK  text photo_file }
  COMPLAINT_UPDATES { int id PK  int complaint_id FK  int user_id FK  text status  text note }
  NOTIFICATIONS { int id PK  int user_id FK  text title  timestamptz read_at }
  AUDIT_LOGS { int id PK  int user_id FK  text action  text entity }
  TIMETABLE_SLOTS { int id PK  int department_id FK  int year  int weekday  time start_time  time end_time  text subject  int faculty_id FK  int room_id FK }
  CAMPUS_GROUPS { int id PK  text name  text kind  int created_by FK  bool active }
  GROUP_MEMBERS { int group_id PK  int user_id PK  text role "admin or member" }
  GROUP_MESSAGES { int id PK  int group_id FK  int user_id FK  text body  timestamptz deleted_at }
  ASSESSMENTS { int id PK  text title  text subject  int department_id FK  int year  numeric max_marks  numeric pass_marks  text status "draft or published"  int created_by FK }
  ASSESSMENT_SCORES { int assessment_id PK  int student_id PK  numeric marks  bool absent }
  ANNOUNCEMENTS { int id PK  text title  text audience  int department_id FK  bool pinned  timestamptz expires_at }
```

## Tables at a glance (24 tables)

| Table | Purpose |
|---|---|
| `departments` | Academic departments and the service departments (Electrical, Plumbing, ...) that receive complaints |
| `users` | Every account. `role` is one of the eight roles. Students also have `roll_no`, `year`, `mentor_id` |
| `settings` | Key/value settings. Currently holds the campus geo-fence (`lat`, `lng`, `radius_m`) |
| `latecomers` | One row per late arrival, with ID card status and timestamps |
| `rooms`, `room_schedule` | Room directory with facilities, and the regular weekly timetable used for live availability |
| `bookings` | Hall/room reservations. Event venues are stored here too (`event_id` is set) |
| `gate_passes` | Pass requests, decisions, the QR token, GPS at request / exit / return |
| `events`, `teams`, `event_registrations`, `event_feedback`, `certificates` | Event lifecycle, registrations (one row per participant), feedback and issued certificates |
| `complaints`, `complaint_updates` | Complaints and their progress history |
| `notifications` | In-app notifications |
| `audit_logs` | Who did what for key actions. Read-only for the application |
| `timetable_slots` | Weekly class timetable per department and year; also marks rooms as in use |
| `campus_groups`, `group_members`, `group_messages` | Groups among students and staff with a message board (messages are hidden, never erased) |
| `assessments`, `assessment_scores` | Tests and assignments, marks per student, and whether results are published |
| `announcements` | Notice board posts with an audience (everyone, students, staff, one department) |

## Design notes
- **Integrity in the database:** CHECK constraints for roles and statuses, `end_at > start_at`, unique `(event_id, user_id)` registrations, unique QR tokens.
- **No double booking:** booking approval locks the room row (`SELECT ... FOR UPDATE`) before re-checking for overlaps, so two simultaneous approvals cannot both succeed.
- **No double registration / overbooking:** event registration locks the event row while it counts seats.
- **Passwords** are stored only as bcrypt hashes.
- **Statuses such as `overdue` and `expired`** are computed when reading (from the current time) rather than stored, so they are always correct.
