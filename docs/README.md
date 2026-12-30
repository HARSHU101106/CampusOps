# CampusOps documentation

CampusOps is a campus operations web application. The browser client is built with React and Vite, the API uses Node.js and Express, and PostgreSQL stores application data. During development the client and API run separately; in production the API can serve the built client.

## Documentation map

| Guide | What it covers |
|---|---|
| [Architecture](./ARCHITECTURE.md) | Application layers, request flow, and security design |
| [API reference](./API.md) | Routes, roles, request conventions, and response codes |
| [Database design](./DATABASE.md) | Schema, relationships, and integrity rules |
| [Data management](./DATA_MANAGEMENT.md) | Retention, access to historical records, backups, and upgrades |
| [Deployment](./DEPLOYMENT.md) | Hosting the application and configuring a production environment |
| [Testing](./TESTING.md) | Test suites, coverage areas, and manual checks |

For the feature overview, demo accounts, and full local installation instructions, start with the [project README](../README.md).

## Local development

### Prerequisites

- Node.js 20 or newer
- PostgreSQL 14 or newer, available locally or through Docker Compose

### First-time setup

From the repository root:

```sh
npm run install:all
```

Create a PostgreSQL database and user, then copy `server/.env.example` to `server/.env` and configure the database connection. With the included Docker Compose database, start PostgreSQL using:

```sh
docker compose up -d
```

Initialize the schema and demo data, then run the API and client:

```sh
npm run db:setup
npm run dev
```

Open `http://localhost:5173`. The API listens on `http://localhost:4000`; the Vite development server proxies `/api` requests to it. The root [project README](../README.md) lists the demo accounts and their shared demo password.

### Useful commands

Run these from the repository root:

| Command | Purpose |
|---|---|
| `npm run dev` | Run the API and Vite client together |
| `npm run build` | Build the client for production |
| `npm test` | Run the server and client test suites; see the [testing guide](./TESTING.md) for database and API prerequisites |
| `npm run db:setup` | Apply the schema and add demo data only when the database is empty |
| `npm run db:migrate` | Apply schema upgrades without seeding |
| `npm run db:seed-extra` | Add optional extra demo data to an existing database |
| `npm run db:fence -- <lat> <lng> <radius-m>` | Set the campus geo-fence |
| `npm run db:reset` | Drop and recreate the database schema; **deletes all data** |

## Configuration and safety

The server loads environment variables from `server/.env`. The main settings are:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `DB_SSL` | Set to `true` when the database provider requires SSL |
| `PORT` | API port (defaults to `4000`) |
| `CLIENT_ORIGIN` | Allowed browser origin for credentialed API requests |
| `JWT_SECRET` | Secret used to sign sessions; use a unique random value of at least 24 characters in production |
| `NODE_ENV` | Set to `production` for production security behavior |
| `DEMO_MODE` | Enables the demo-location option for gate-pass testing |
| `CAMPUS_NAME`, `CAMPUS_TZ` | Campus display name and time zone |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional email delivery for notifications |

Keep `server/.env` and any real credentials out of version control. Change demo passwords and disable demo accounts before using the system with real users. Never run `npm run db:reset` against a database whose data must be retained.

## Code layout

```text
client/
  src/
    components/    Shared UI components
    lib/           API client, authentication, formatting, and hooks
    pages/         Application screens
server/
  db/              PostgreSQL schema, setup, and seed scripts
  src/
    middleware/    Authentication and request middleware
    routes/        API endpoints grouped by feature
    lib/           Shared server-side helpers
  tests/            API integration tests
docs/               Architecture, API, database, operations, and testing guides
scripts/             Documentation and backup utilities
```

## Typical change workflow

1. Start from the repository root and install dependencies if needed.
2. Run `npm run dev` and make the change in the relevant client, server, or database layer.
3. Run the smallest relevant test while iterating, then `npm test` and `npm run build` for broader validation.
4. Update the relevant guide when changing an API, schema, configuration, deployment behavior, or operational procedure.
5. For production changes, take a database backup first and follow the [data management](./DATA_MANAGEMENT.md) and [deployment](./DEPLOYMENT.md) guides.

The API reference can be regenerated from the server route files with `npm run docs:api`.
