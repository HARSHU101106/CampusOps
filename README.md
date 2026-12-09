# CampusOps: Campus Operations Management

One web application for six campus operations, with eight role-based dashboards.

| Module | What it does |
|---|---|
| 1. Latecomers | Record late arrivals, track ID card collection and return, flag repeat latecomers, export reports |
| 2. Classrooms | Room directory (capacity, floor, facilities) with live availability from bookings and the weekly timetable |
| 3. Hall booking | Request a hall, instant clash check, approve / reject / cancel, notifications |
| 4. Gate pass | Student request, mentor/HOD approval, QR pass, security scan, exit and return times, GPS geo-fence |
| 5. Events | Create, approve, register (individual or team), QR attendance, feedback, PDF certificates |
| 6. Complaints | Raise with photo, auto-route to a department, assign, track, resolve, report |

Roles: Super Admin, Campus Administrator, HOD, Faculty / Staff, Student, Security, Maintenance Staff, Event Coordinator.

**Stack:** React + Vite + Tailwind CSS (client) · Node.js + Express (API) · PostgreSQL · JWT in an HTTP-only cookie · Leaflet + OpenStreetMap · `qrcode` and `html5-qrcode` · PDFKit.

---

## 1. Run it on your computer

### What you need
- **Node.js 20 or newer** (https://nodejs.org)
- **PostgreSQL 14 or newer**, either installed normally or via Docker (`docker compose up -d` uses the included `docker-compose.yml`)

### Steps

```bash
# 1. Install everything (run in the project root)
npm run install:all

# 2. Create the database (skip if you used docker compose)
#    Linux/macOS:
sudo -u postgres psql -c "CREATE USER campusops WITH PASSWORD 'campusops';"
sudo -u postgres psql -c "CREATE DATABASE campusops OWNER campusops;"
#    Windows: open "SQL Shell (psql)" and run the same two commands without "sudo -u postgres".

# 3. Configure
cp server/.env.example server/.env        # Windows: copy server\.env.example server\.env
#    then open server/.env and change JWT_SECRET to a long random value, at least 24 characters (and CAMPUS_NAME if you like)

# 4. Create the tables and demo data
npm run db:setup

# 5. Start the app (API on :4000, web app on :5173)
npm run dev
```

Open **http://localhost:5173** and sign in.

### Demo accounts (password for all: `Campus@123`)

| Role | Email |
|---|---|
| Student | student@campus.test |
| Faculty (mentor of the demo student) | faculty.cs@campus.test |
| HOD (Computer Science) | hod.cs@campus.test |
| Security | security@campus.test |
| Campus Administrator | campusadmin@campus.test |
| Event Coordinator | coordinator@campus.test |
| Maintenance (Electrical) | electrical@campus.test |
| Super Admin | admin@campus.test |

More accounts exist (see the "Demo accounts" box on the sign-in page). **Delete or re-password the demo accounts before real use**: Administration → Users.

### Try the gate pass flow in 2 minutes
1. Sign in as **Student** → Gate pass → New request. On a laptop without GPS click **Use demo location (inside campus)** (needs `DEMO_MODE=true`) → Request.
2. Sign in as **Faculty** (`faculty.cs@campus.test`) → Gate pass → Approve.
3. Back as Student → My passes → **Show QR**.
4. Sign in as **Security** → Gate scan → type or scan the code → **Let student out**. Scan again to log the return.

> **Set your real campus boundary:** sign in as Super Admin → Administration → Campus boundary, click the map on your campus, set the radius, Save. The demo boundary is a placeholder.

---

## 2. Run it as one production server

```bash
npm run build          # builds the React app into client/dist
NODE_ENV=production JWT_SECRET=<long random> DATABASE_URL=<your db> npm start
```
The Express server then serves both the API and the web app on one port. See `docs/DEPLOYMENT.md` for a free-tier hosting walkthrough (Render + Neon).

## 3. Run the tests

```bash
# API integration tests (need a SEPARATE empty test database; it is wiped on every run)
sudo -u postgres psql -c "CREATE DATABASE campusops_test OWNER campusops;"
npm test --prefix server

# Page render tests (need the API running on :4000 with demo data)
npm run dev --prefix server      # in another terminal
npm test --prefix client
```
Results from the build of this package are in `docs/TESTING.md`.

## 4. Project layout

```
campusops/
├── client/                React app (Vite + Tailwind)
│   └── src/
│       ├── pages/         One file per screen (Dashboard, Latecomers, Rooms, Bookings, GatePass, Events, Complaints, Admin ...)
│       ├── components/    Layout, shared UI kit (ui.jsx), QR scanner, map
│       ├── lib/           API helper, auth context, hooks, formatting
│       └── nav.js         Which role sees which menu item
├── server/
│   ├── db/                schema.sql, setup.js (tables + demo data)
│   ├── src/
│   │   ├── routes/        One file per module (the REST API)
│   │   ├── middleware/    Authentication and role checks
│   │   └── lib/           Notifications, geo-fence maths, CSV, uploads, booking clash check
│   └── tests/             API integration tests
├── docs/                  API.md, DATABASE.md (ER diagram), ARCHITECTURE.md, DEPLOYMENT.md, TESTING.md
└── scripts/gen-api-doc.mjs
```

## 5. How the main rules work

- **Access control:** every API route checks the signed-in user's role on the server. Hiding a menu item is only cosmetic. HODs only see their own department; faculty only see their own mentees; students only see their own records.
- **Hall clashes:** two bookings cannot overlap in the same room. The check runs when a request is made and again, under a database lock, when it is approved.
- **Geo-fence:** a student can only request a gate pass while their phone's GPS places them inside the campus circle. Security's scans record the scanner's GPS and flag scans made outside the circle.
- **QR codes:** gate passes and event entries each have a random 128-bit token. The QR contains only that token; all details are looked up on the server.
- **Notifications:** stored in the app (bell icon). If you fill in the `SMTP_*` settings, the same messages are also emailed.

## 6. Known limitations
- Browser GPS can be spoofed by a determined user, and indoor accuracy varies. It is a deterrent and an audit trail, not a guarantee.
- There is no self-service "forgot password"; the Super Admin resets passwords (Administration → Users).
- Email, QR scanning by camera and GPS need HTTPS in real deployments (hosting platforms provide it). `http://localhost` is allowed by browsers for development.
- The classroom timetable is a simple weekly grid loaded by the seed script; there is no timetable editor screen yet.
- Photos are stored on the server disk. On hosts with temporary disks (many free tiers) uploaded photos are lost on redeploy; use a persistent disk or object storage for real use.
