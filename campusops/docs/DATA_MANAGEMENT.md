# Data management: past records, retention, backups and upgrades

This page answers "who can see old records?" and "how is the database kept safe and tidy?".

## 1. Nothing is thrown away

| What | How it is kept |
|---|---|
| Late arrivals, gate passes, bookings, events, complaints, results | Never deleted by the app. Status changes (approved, returned, closed, cancelled) are recorded on the same row with timestamps. |
| Gate pass exits and returns | Kept permanently with time, the guard who scanned and whether the scan was inside the campus fence. |
| Users | Disabled, never deleted, so old records still show the right name. |
| Rooms, groups | Marked inactive or archived, not erased. |
| Group messages | A deleted message is hidden and records who removed it; the text stays in the database for moderation. |
| Important actions | Written to the **activity log** (sign-ins, approvals, publishing results, deleting items). The log is read-only: the application has no way to edit or delete it. |

The only things that can be hard-deleted are items with no history value: a **draft** (unpublished) assessment, a notice, a timetable period. Each deletion is written to the activity log.

## 2. Who can see past records

| Record | Student | Security | Faculty | HOD | Campus Admin | Super Admin |
|---|---|---|---|---|---|---|
| Late arrivals (all dates) | Own | All students | Own department | Own department | All | All |
| Gate pass history | Own | Full movement log (all exits and returns) | Own mentees | Own department | All | All |
| Movement log with date range, search, CSV | No | Yes | No | Own department | Yes | Yes |
| Complaints | Own | Own | Own | Own department | All | All |
| Results | Own, published only | No | Own assessments | Own department | Read all | Read all |
| Timetable | Own class | No | Own class and teaching | Own department (edit) | All (edit) | All (edit) |
| Group messages | Groups they belong to | Groups they belong to | Groups they belong to | Groups they belong to | Any group (moderation) | Any group (moderation) |
| Activity log | No | No | No | No | Yes | Yes |

These rules are checked on the server for every request and are covered by automated tests that create 200-day-old records and confirm each role sees exactly its own slice.

**Security guards** open **Movement log**: search by name or roll number, choose a date range, filter (currently outside, returned, late, scanned outside the fence), page through results and download CSV. **Latecomers** also lists every past late arrival with date filters and a CSV report.

## 3. How the database is kept in order

- **One schema file** (`server/db/schema.sql`). Every statement is `CREATE ... IF NOT EXISTS` / `ADD ... IF NOT EXISTS`, so it can be applied to a live database any number of times without touching data.
- **Automatic upgrade on start.** When the server starts it applies the schema first (guarded by a database lock so two servers starting together cannot collide). Deploying a newer version therefore upgrades the live database by itself. A test applies it twice and checks that no rows change.
- **Integrity rules inside the database:** foreign keys, CHECK constraints on every status, unique constraints (one registration per person per event, unique QR tokens, unique roll numbers and emails).
- **Concurrency:** room and event rows are locked while bookings are approved and seats counted, so two people cannot take the same slot.
- **Indexes** on the columns used for history searches (dates, students, statuses).
- **Passwords** are stored as bcrypt hashes only.
- `npm run db:migrate` applies the schema by hand. `npm run db:setup` also adds demo data, but only into an empty database. `npm run db:reset` **deletes everything**; never run it on live data.

## 4. Backups

- **Hosted database (Neon):** Neon keeps its own history that lets you restore to an earlier point. How far back depends on your plan, so check the restore window in the Neon console and do not rely on it alone.
- **Your own copy:** run `scripts/backup.sh` (needs the PostgreSQL client tools):
  ```
  DATABASE_URL="<your connection string>" ./scripts/backup.sh
  ```
  It writes a dated `.sql` file and keeps the newest 30. Do this before every term, before every upgrade, and after results are published.
- **Restore:** create an empty database and run `psql "<new connection string>" < backups/campusops-DATE.sql`.
- **Uploaded photos** are stored on the server's disk and are not in the database dump. On free hosting they can disappear on redeploy; for lasting storage use a persistent disk or object storage.

## 5. Suggested routine
1. Weekly: download a backup.
2. Each term: set up the new timetable and add new students (Administration, Users).
3. Each year: disable graduated students. Their records remain for reports.
4. Check the **Activity log** and the **Records held** panel (Administration → Activity log) for anything unexpected.

## 6. Privacy notes
- Students see only their own results, and only after the teacher publishes them.
- Group messages can be reviewed by the Campus Administrator and Super Admin for safety. The group page says so.
- Anyone leaving the college should be disabled, not deleted.
