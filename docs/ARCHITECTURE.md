# System architecture

```mermaid
flowchart LR
  subgraph Browser["Browser (phone / laptop)"]
    UI["React app (Vite + Tailwind)"]
    GPS["Geolocation API"]
    CAM["Camera (html5-qrcode)"]
    MAP["Leaflet + OpenStreetMap tiles"]
  end
  subgraph Server["Node.js + Express (one process)"]
    STATIC["Serves client/dist"]
    AUTHMW["auth + role middleware (JWT cookie)"]
    ROUTES["REST routes: latecomers, rooms, bookings, gate passes, events, complaints, users"]
    LIB["Libs: notify, geo-fence, QR, PDF, CSV, upload check"]
  end
  DB[("PostgreSQL")]
  FILES[("uploads/ (complaint photos)")]
  SMTP["SMTP (optional email)"]
  UI -->|"HTTPS /api (cookie)"| AUTHMW --> ROUTES --> LIB
  UI --> STATIC
  GPS --> UI
  CAM --> UI
  MAP --> UI
  ROUTES --> DB
  LIB --> FILES
  LIB --> SMTP
```

## Layers
1. **Client** (`client/src`): pages call the API through one helper (`lib/api.js`) that handles JSON, errors and expired sessions. The menu comes from `nav.js`, which maps roles to items. Forms show errors from the server next to the field.
2. **API** (`server/src/routes`): one router per module. Each route validates input with Zod, checks the role, runs SQL with parameters (never string-built values), and writes notifications.
3. **Database**: PostgreSQL, accessed with `pg`. Multi-step changes (approving an event and reserving its venue; registering a team) run in transactions.

## Security design
| Concern | What is done |
|---|---|
| Authentication | bcrypt password hashes; JWT in an HTTP-only, SameSite=Lax cookie (Secure in production); 8-hour sessions; login rate limit |
| Authorization | `allow(...roles)` middleware on every protected route plus ownership/department checks inside handlers (e.g. HOD only for own department, faculty only for own mentees) |
| Input | Zod validation on every body; parameterised SQL; JSON body limit 100 KB |
| Uploads | JPG/PNG/WebP only, 3 MB, random filenames, file signature (magic bytes) verified, served only to signed-in users |
| Headers | Helmet with a Content-Security-Policy; HSTS and HTTPS upgrade in production |
| CSV exports | Cells starting with `=`, `+`, `-`, `@` are prefixed so spreadsheets do not run them as formulas |
| Error handling | Users get readable messages; stack traces stay in the server log |
| Accounts | Disabled accounts cannot sign in; admins cannot disable or demote themselves |

## Request example: approving a booking
1. Browser sends `PATCH /api/bookings/12/decision` with the cookie.
2. `auth` loads the user from the database; `allow('campus_admin','hod')` checks the role.
3. The handler locks the booking and room rows, confirms the HOD owns the requester's department, re-checks for overlaps, then updates the booking.
4. A notification is stored for the requester (and emailed when SMTP is configured); an audit row is written.
