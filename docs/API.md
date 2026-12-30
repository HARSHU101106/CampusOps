# CampusOps API reference

Generated from the route files by `node scripts/gen-api-doc.mjs`. Base URL: `/api`.

## Conventions

- **Authentication:** `POST /api/auth/login` sets an HTTP-only cookie (`campusops_token`, 8 hours). All medical referrals and clinic reports require a signed-in CampusOps account.
- **Roles:** the *Roles* column lists who may call an endpoint. "Any signed-in user" means the route has no role gate of its own and either returns data scoped to the caller (for example only their own records) or applies finer rules inside the handler. A wrong role gets `403`.
- **Request and response bodies** are JSON, except `POST /api/complaints` (multipart form data with an optional `photo` file) and the CSV/PDF downloads.
- **Errors** always look like `{ "error": "Readable message", "fields": { "fieldName": "Problem" } }`. `fields` appears on validation errors (HTTP 400).
- **Status codes:** 200 OK, 201 Created, 400 validation, 401 not signed in, 403 not allowed, 404 not found, 409 conflict (for example a booking clash or an action that is not valid in the current state).
- **Times** are ISO-8601 UTC strings. The UI shows them in the campus time zone.

## Authentication

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | Public |  |
| POST | `/api/auth/logout` | Public |  |
| GET | `/api/auth/me` | Any signed-in user |  |
| POST | `/api/auth/change-password` | Any signed-in user |  |

## Users and departments

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/departments` | Any signed-in user |  |
| POST | `/api/departments` | super admin |  |
| DELETE | `/api/departments/:id` | super admin |  |
| GET | `/api/users` | super admin, campus admin, hod |  |
| GET | `/api/teaching-staff` | super admin, campus admin, hod |  |
| GET | `/api/users/students` | super admin, campus admin, hod, faculty, security, event coordinator | Student search used by security, faculty, HODs and admins when picking a student. |
| POST | `/api/users` | super admin |  |
| PATCH | `/api/users/:id` | super admin |  |
| DELETE | `/api/users/:id` | super admin |  |
| POST | `/api/users/:id/reset-password` | super admin |  |

## Settings and geo-fence

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/settings` | Any signed-in user |  |
| PUT | `/api/settings/geofence` | super admin |  |

## Dashboards

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/dashboard` | Any signed-in user |  |

## Module 1: Latecomers

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/latecomers` | super admin, campus admin, hod, faculty, security, student |  |
| POST | `/api/latecomers` | security, campus admin |  |
| PATCH | `/api/latecomers/:id/id-card` | security, campus admin |  |
| GET | `/api/latecomers/repeat` | super admin, campus admin, hod, faculty, security |  |
| GET | `/api/latecomers/report.csv` | super admin, campus admin, hod, faculty, security |  |

## Module 2: Classrooms

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/rooms` | Any signed-in user |  |
| GET | `/api/rooms/:id` | Any signed-in user |  |
| POST | `/api/rooms` | super admin, campus admin |  |
| PATCH | `/api/rooms/:id` | super admin, campus admin |  |
| DELETE | `/api/rooms/:id` | super admin, campus admin |  |

## Module 3: Hall booking

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/bookings/availability` | super admin, campus admin, hod, faculty, event coordinator, security |  |
| GET | `/api/bookings/calendar` | super admin, campus admin, hod, faculty, event coordinator, security |  |
| GET | `/api/bookings` | super admin, campus admin, hod, faculty, event coordinator, security |  |
| POST | `/api/bookings` | faculty, hod, event coordinator, campus admin |  |
| PATCH | `/api/bookings/:id/decision` | campus admin, hod |  |
| PATCH | `/api/bookings/:id/cancel` | faculty, hod, event coordinator, campus admin |  |

## Module 4: Gate pass

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| POST | `/api/gatepasses` | student |  |
| GET | `/api/gatepasses` | Any signed-in user |  |
| GET | `/api/gatepasses/movements` | security, campus admin, hod, super admin |  |
| GET | `/api/gatepasses/lookup/:token` | security, campus admin | Security scans a QR (or types the code) and sees who the student is and whether the pass is valid. |
| PATCH | `/api/gatepasses/:id/decision` | hod, campus admin, super admin |  |
| PATCH | `/api/gatepasses/:id/cancel` | student |  |
| GET | `/api/gatepasses/:id/qr` | Any signed-in user | The student's own QR image (staff roles can also fetch it for support). |
| POST | `/api/gatepasses/:id/exit` | security, campus admin |  |
| POST | `/api/gatepasses/:id/return` | security, campus admin |  |

## Module 5: Medical support

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| POST | `/api/medical-requests` | student |  |
| GET | `/api/medical-requests` | student, faculty, hod, campus admin, super admin, clinic staff |  |
| PATCH | `/api/medical-requests/:id/decision` | faculty, hod, campus admin, super admin |  |
| POST | `/api/medical-requests/:id/report` | clinic staff |  |

## Module 6: Events

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/events` | Any signed-in user |  |
| GET | `/api/events/my/registrations` | student |  |
| GET | `/api/events/registrations/:regId/qr` | student |  |
| POST | `/api/events/attendance/scan` | event coordinator, faculty, hod, campus admin | Organiser scans a participant's QR to mark attendance. |
| GET | `/api/events/:id` | Any signed-in user |  |
| POST | `/api/events` | event coordinator, faculty, hod, campus admin |  |
| PATCH | `/api/events/:id` | event coordinator, faculty, hod, campus admin |  |
| POST | `/api/events/:id/submit` | event coordinator, faculty, hod, campus admin |  |
| PATCH | `/api/events/:id/decision` | campus admin, hod |  |
| POST | `/api/events/:id/cancel` | event coordinator, faculty, hod, campus admin |  |
| POST | `/api/events/:id/register` | student |  |
| DELETE | `/api/events/:id/register` | student |  |
| GET | `/api/events/:id/registrations` | Any signed-in user |  |
| POST | `/api/events/:id/feedback` | student |  |
| GET | `/api/events/:id/feedback` | Any signed-in user |  |
| GET | `/api/events/:id/certificate` | Any signed-in user |  |

## Module 7: Complaints

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/complaints` | Any signed-in user |  |
| GET | `/api/complaints/report` | campus admin, super admin, hod |  |
| GET | `/api/complaints/:id` | Any signed-in user |  |
| POST | `/api/complaints` | student, faculty, hod, campus admin, security, event coordinator, maintenance | multipart/form-data: text fields + optional "photo" file |
| PATCH | `/api/complaints/:id/assign` | campus admin, super admin |  |
| PATCH | `/api/complaints/:id/status` | Any signed-in user |  |
| GET | `/api/maintenance-staff` | campus admin, super admin |  |

## Timetable

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/timetable` | student, faculty, hod, campus admin, super admin, event coordinator |  |
| POST | `/api/timetable` | hod, campus admin, super admin |  |
| PATCH | `/api/timetable/:id` | hod, campus admin, super admin |  |
| DELETE | `/api/timetable/:id` | hod, campus admin, super admin |  |

## Groups and messages

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/directory` | Any signed-in user | People picker for groups |
| GET | `/api/groups` | Any signed-in user |  |
| POST | `/api/groups` | Any signed-in user |  |
| GET | `/api/groups/:id` | Any signed-in user |  |
| PATCH | `/api/groups/:id` | Any signed-in user |  |
| DELETE | `/api/groups/:id` | Any signed-in user |  |
| POST | `/api/groups/:id/members` | Any signed-in user |  |
| DELETE | `/api/groups/:id/members/:userId` | Any signed-in user |  |
| PATCH | `/api/groups/:id/members/:userId` | Any signed-in user |  |
| GET | `/api/groups/:id/messages` | Any signed-in user |  |
| POST | `/api/groups/:id/messages` | Any signed-in user |  |
| DELETE | `/api/groups/:id/messages/:mid` | Any signed-in user |  |

## Results and scores

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/assessments` | faculty, hod, campus admin, super admin |  |
| POST | `/api/assessments` | faculty, hod |  |
| GET | `/api/assessments/:id` | faculty, hod, campus admin, super admin |  |
| PUT | `/api/assessments/:id/scores` | faculty, hod |  |
| POST | `/api/assessments/:id/publish` | faculty, hod |  |
| POST | `/api/assessments/:id/unpublish` | faculty, hod |  |
| DELETE | `/api/assessments/:id` | faculty, hod |  |
| GET | `/api/assessments/:id/export.csv` | faculty, hod, campus admin, super admin |  |
| GET | `/api/my-results` | student | Student view: only PUBLISHED results, only their own |

## Notice board

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/announcements` | Any signed-in user |  |
| POST | `/api/announcements` | campus admin, super admin, hod |  |
| DELETE | `/api/announcements/:id` | campus admin, super admin, hod |  |

## Activity log and system overview

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/audit` | super admin, campus admin | Who did what, kept permanently. Read-only: there is no endpoint that edits or removes audit rows. |
| GET | `/api/system/overview` | super admin | A quick health report of the data held, for the administrator |

## Notifications and files

| Method | Endpoint | Roles | Notes |
|---|---|---|---|
| GET | `/api/notifications` | Any signed-in user |  |
| GET | `/api/notifications/unread-count` | Any signed-in user |  |
| POST | `/api/notifications/read-all` | Any signed-in user |  |
| PATCH | `/api/notifications/:id/read` | Any signed-in user |  |
| GET | `/api/files/:name` | Any signed-in user | Complaint photos are served only to signed-in users. |

## Role names

`super_admin`, `campus_admin`, `hod`, `faculty`, `student`, `security`, `maintenance`, `event_coordinator`, `clinic_staff`.

## Example: request a gate pass

```http
POST /api/gatepasses
Content-Type: application/json
Cookie: campusops_token=...

{ "type": "personal", "reason": "Doctor appointment",
  "out_at": "2026-12-03T09:30:00.000Z", "expected_return_at": "2026-12-03T13:00:00.000Z",
  "lat": 12.9559, "lng": 80.1452 }
```

`201 { "id": 12 }`, or `403 { "error": "You appear to be 842 m from the campus fence..." }` when the student is outside the boundary.

## Example: validation error

```json
{ "error": "Please fix the highlighted fields.", "fields": { "late_date": "Enter a valid date" } }
```
