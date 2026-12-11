# Test cases and results

## How the tests were run
- Environment: Ubuntu, Node 22, PostgreSQL 16.
- **API integration tests** (`server/tests/api.test.js`): start the real Express app against a real, freshly seeded PostgreSQL test database and call the HTTP API as different users.
- **Page render tests** (`client/src/smoke.test.jsx`): render every screen for every role in a simulated browser (jsdom) against the running API with the demo data, and fail on any crash, console error, error banner or "no access" message.

## Results (this build)

| Suite | Tests | Checks | Result |
|---|---|---|---|
| API integration | 18 groups | 314 assertions | **18 passed, 0 failed** (about 6 s) |
| Page render (8 roles, every screen and tab) plus one interaction test | 120 | n/a | **120 passed, 0 failed** (about 12 s) |
| Production build (`npm run build`) | n/a | n/a | Built without errors |

## API test groups

| # | Area | What is checked |
|---|---|---|
| 1 | Authentication | Wrong password rejected; no cookie gets 401; password hash never returned; empty login gets 400 |
| 2 | Role access | Student cannot list users, create rooms or book halls; security cannot approve; faculty cannot create users or change the geo-fence; HOD sees only own department |
| 3 | Dashboards | All 16 test accounts across the 8 roles get a dashboard |
| 4 | Module 1 Latecomers | Field validation; 3rd late arrival flags a repeat latecomer and notifies the HOD; department isolation; ID card collected then returned, never twice; student sees only own records; CSV report |
| 5 | Module 2 Classrooms | Filters by capacity and facilities; live "occupied / available" at a chosen time; create, duplicate, invalid, remove |
| 6 | Module 3 Hall booking | Overlapping requests, approval rules, clash refusal at request and at approval, reject reason, cancellation frees the slot, notifications |
| 7 | Module 4 Gate pass | Geo-fence refusal outside the campus (using the seeded Chromepet boundary), one open pass, approval rules by mentor / HOD, QR access, security lookup, exit once, return flagged outside fence, movement log, only Super Admin moves the fence |
| 8 | Module 5 Events | Approval reserves the venue, team size and capacity rules, QR attendance, feedback, certificate PDF only after the event and only for attendees |
| 9 | Module 6 Complaints | Photo checks (type, size, real image signature), automatic routing, visibility by department, resolution flow, assignment rules, reports |
| 10 | Users | Duplicate and weak input, password reset, disabled accounts, cannot disable yourself |
| 11 | Safety | SQL-injection style input, malformed dates, encoded path traversal, users table intact |
| 12 | **Past records** | A late arrival and a gate pass from 200 days ago are created, then each role is checked: security sees them with date filters, search, paging and CSV; students see only their own; a mentor sees her mentees; a different faculty member does not; the department HOD sees them and another department's HOD does not; students and faculty cannot open the movement log; only administrators read the activity log, and no endpoint can delete it |
| 13 | **Database upgrade** | Applying the schema twice leaves all existing rows unchanged |
| 14 | **Timetable** | Students see only their own class; faculty see their teaching; HOD adds and edits periods; clashes of class, room and teacher are refused; other department's HOD and students are refused; the timetable marks rooms as in use |
| 15 | **Groups** | Only members see a group; added people are notified; students can add students but not staff; staff groups are staff-only; administrators can moderate; deleted messages are hidden, not erased; a sole admin cannot leave; archiving works |
| 16 | **Results** | Marks stay private until published; maximum marks enforced; incomplete results need confirmation; other teachers and departments cannot read or edit; published results are locked; students see only their own with percentage and pass / fail / absent; unpublish hides them again; notifications sent |
| 17 | **Notice board** | Audience rules (everyone, students, staff, department); HODs limited to their department; expired notices hidden; pinned first; notifications and dashboard display |
| 18 | **Student complaints** | A student raises and follows a complaint, others cannot see it, the department can, the student confirms the fix |

## Manual checks recommended before your demo
These need a real browser and a phone, which automated tests here could not cover.

| Check | Expected |
|---|---|
| Sign in as each of the 8 roles | Each sees its own menu and dashboard; opening another role's URL shows "You do not have access" |
| Phone: student → Gate pass → New request | Browser asks for location permission; inside the campus circle the request is accepted |
| Phone: security → Gate scan → Start camera | Camera opens; scanning the student's QR shows their details and a green "Valid pass" |
| Laptop with no GPS | With `DEMO_MODE=true` the "Use demo location" button appears |
| Open Groups on two devices | A message sent on one appears on the other within about 8 seconds |
| Resize the window to phone width | Bottom navigation appears; tables turn into stacked cards |
| Complaint with a phone photo | Photo uploads and shows on the complaint page |
| Certificate | After an event ends and attendance is marked, the student can download a PDF |

## Not covered
- Visual review in real browsers (layout was built to the design system but only checked through automated render tests).
- Load testing, and email delivery (needs your SMTP details).
