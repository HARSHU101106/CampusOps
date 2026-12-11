# Deployment guide (free-tier friendly)

The app runs as **one Node service** (API + built web app) plus **one PostgreSQL database**.
Suggested free setup: **Neon** (database) + **Render** (web service). No Docker is needed anywhere. Free plans and limits change, so check each provider's current pricing page before relying on them.

## 1. Database (Neon)
1. Create a Neon project and a database.
2. Copy the connection string (it looks like `postgres://user:pass@host/dbname?sslmode=require`).

## 2. Create the tables once, from your computer
```bash
cd server
DATABASE_URL="<neon connection string>" DB_SSL=true npm run db:setup
```
This creates the tables **and the demo accounts**. For a real campus, afterwards sign in as `admin@campus.test`, create your real users, then disable or delete the demo ones.

## 3. Web service (Render)
Push the project to GitHub, then on Render create a **Web Service** from the repo:

| Setting | Value |
|---|---|
| Runtime | Node |
| Build command | `NODE_ENV=development npm run install:all && npm run build` (the prefix makes sure the build tools are installed even if the host defaults to production) |
| Start command | `npm start` |
| Environment variables | `NODE_ENV=production`, `JWT_SECRET=<long random string>`, `DATABASE_URL=<neon string>`, `DB_SSL=true`, `CAMPUS_NAME=<your college>`, `CAMPUS_TZ=Asia/Kolkata`, `DEMO_MODE=false` |

For a demonstration you may keep `DEMO_MODE=true` so people without GPS can use the demo-location button; set it to `false` for real use.

Optional: `CLIENT_ORIGIN=https://<your-service>.onrender.com`, and the `SMTP_*` variables for email.

Open the Render URL and sign in. HTTPS is provided by the platform, which is required for the phone camera (QR scanning) and GPS.

## 4. After deployment
1. Super Admin → Administration → **Campus boundary**: set the real campus centre and radius.
2. Add your departments, users and rooms.
3. Test on a real phone: a student requests a pass from inside campus; security scans it.

## Things to know about free hosting
- **Sleeping services:** a free web service may sleep when idle and take a while to wake. Open the site a few minutes before a demo.
- **Photos:** complaint photos are saved on the server's disk, which on many free plans is wiped at each deploy or restart. For lasting storage attach a persistent disk or move uploads to object storage.
- **Backups:** use your database provider's backup features, and avoid running `db:reset` on a live database (it deletes everything).

## Other hosts
Any host that can run Node 20+ and reach a PostgreSQL database works the same way: build the client, set the environment variables, run `npm start`.

## Updating a site that is already live
1. Replace the changed files in your GitHub repository (do not upload your own `.env`).
2. Render redeploys automatically (or press **Manual Deploy**).
3. On start the server **upgrades the database by itself**: new tables are added, existing data is untouched. No manual step is needed.
4. Optional, once: to add demo timetable, groups, notices and results to an existing database, run from your computer:
   `DATABASE_URL="<neon string>" DB_SSL=true npm run db:seed-extra --prefix server`
5. Set the campus boundary in the app (Administration, Campus boundary) or run:
   `DATABASE_URL="<neon string>" DB_SSL=true npm run db:fence --prefix server -- 12.9559 80.1452 250`
6. Reload the browser with Ctrl+F5 so the new screens load.

Take a backup first (`scripts/backup.sh`, see `docs/DATA_MANAGEMENT.md`).
