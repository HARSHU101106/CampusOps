# Test cases and results

## How the tests were run
- Environment: Ubuntu, Node 22, PostgreSQL 16.
- **API integration tests** (`server/tests/api.test.js`): start the real Express app against a real, freshly seeded PostgreSQL test database and call the HTTP API as different users.
- **Page render tests** (`client/src/smoke.test.jsx`): render every screen for every role in a simulated browser (jsdom) against the running API with the demo data, and fail on any crash, console error, error banner or "no access" message.

## Results (this build)

| Suite | Tests | Assertions | Result |
|---|---|---|---|
| API integration | 11 | 184 | **11 passed, 0 failed** (about 4 s) |
| Page render (8 roles, every screen and tab) | 85 | n/a | **85 passed, 0 failed** (about 8 s) |
| Production build (`npm run build`) | n/a | n/a | Built without errors |

## API test cases

| # | Area | What is checked |
|---|---|---|
| 1 | Authentication | Wrong password rejected; no cookie gets 401; password hash never returned; empty login gets 400 |
| 2 | Role access | Student cannot list users, create rooms, see complaints, book halls; security cannot approve; faculty cannot create users or change the geo-fence; HOD sees only own department |
| 3 | Dashboards | All 16 test accounts across the 8 roles get a dashboard |
| 4 | Module 1 | Invalid date rejected with a field error; 3rd late arrival marks the student a repeat latecomer and notifies the HOD; other department's HOD cannot see the record; ID card collected → returned, and cannot be returned twice; student sees only own records; CSV report downloads |
| 5 | Module 2 | List and filter by capacity and facilities; a timetabled classroom shows "occupied" and an empty hall "available" at a given time; room create / duplicate (409) / invalid capacity (400) / remove |
| 6 | Module 3 | Pending requests can overlap; wrong-department HOD cannot approve; rejection needs a reason; cannot decide twice; approving an overlapping request fails with a clash message; new request over an approved booking refused; past and backwards times refused; cancellation frees the slot; requester notified |
| 7 | Module 4 | Request from outside the geo-fence refused (403); return before exit and missing location refused; one open pass at a time; no QR before approval; non-mentor, other-department HOD and student cannot approve; QR is a PNG; another student cannot fetch it; security lookup shows roll number and verdict; students cannot use the scanner; exit once only; outside-campus list; return scan outside the fence is flagged; movement log; reject needs reason; cancel; only Super Admin can move the fence, radius limits enforced |
| 8 | Module 5 | Draft not open for registration; organiser cannot approve own event; other HOD cannot; approval creates the venue booking and blocks clashes; event bookings are cancelled through the event; team size rules (too small, too large, unknown roll number); capacity and "already in a team" rules; only the leader cancels a team; QR attendance (students and other-department HODs cannot scan, second scan is idempotent); feedback only for attendees, rating 1-5; average computed; certificate refused before the event ends and without attendance, valid PDF afterwards; participant CSV; reject path notifies the organiser |
| 9 | Module 6 | Photo saved and shown; complaint auto-routed to the right department; photo needs login; fake image (wrong signature), wrong type, oversized file and bad category refused; department queue visibility (electrician sees it, plumber does not); resolution note required; worker cannot close; raiser confirms and closes; progress history and notification; admin assignment (staff must belong to the department); non-admin cannot assign; reports and CSV; reports restricted |
| 10 | Users | Duplicate email 409; weak password and missing roll number 400; password reset works; disabled account cannot sign in; cannot disable yourself; change-password validation |
| 11 | Safety | SQL-injection style input is harmless; malformed date refused; encoded path traversal on file download refused; users table intact |

## Manual checks recommended before your demo
These need a real browser and a phone, which automated tests here could not cover.

| Check | Expected |
|---|---|
| Sign in as each of the 8 roles | Each sees its own menu and dashboard; opening another role's URL shows "You do not have access" |
| Phone: student → Gate pass → New request | Browser asks for location permission; inside the campus circle the request is accepted |
| Phone: security → Gate scan → Start camera | Camera opens; scanning the student's QR shows their details and a green "Valid pass" |
| Laptop with no GPS | With `DEMO_MODE=true` the "Use demo location" button appears |
| Resize the window to phone width | Bottom navigation appears; tables turn into stacked cards |
| Complaint with a phone photo | Photo uploads and shows on the complaint page |
| Certificate | After an event ends and attendance is marked, the student can download a PDF |

## Not covered
- Visual review in real browsers (layout was built to the design system but only checked through automated render tests).
- Load testing, and email delivery (needs your SMTP details).
