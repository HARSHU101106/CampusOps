// Builds docs/API.md from the route files so the documentation always matches the code.
// Usage: node scripts/gen-api-doc.mjs
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('server/src/routes');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort();
const title = { auth: 'Authentication', users: 'Users and departments', settings: 'Settings and geo-fence', notifications: 'Notifications and files', dashboard: 'Dashboards',
  latecomers: 'Module 1: Latecomers', rooms: 'Module 2: Classrooms', bookings: 'Module 3: Hall booking', gatepasses: 'Module 4: Gate pass', events: 'Module 5: Events', complaints: 'Module 6: Complaints', timetable: 'Timetable', groups: 'Groups and messages', results: 'Results and scores', announcements: 'Notice board', admin: 'Activity log and system overview' };
const order = ['auth', 'users', 'settings', 'dashboard', 'latecomers', 'rooms', 'bookings', 'gatepasses', 'events', 'complaints', 'timetable', 'groups', 'results', 'announcements', 'admin', 'notifications'];

let md = `# CampusOps API reference

Generated from the route files by \`node scripts/gen-api-doc.mjs\`. Base URL: \`/api\`.

## Conventions

- **Authentication:** \`POST /api/auth/login\` sets an HTTP-only cookie (\`campusops_token\`, 8 hours). Every other endpoint needs that cookie; without it the API answers \`401\`.
- **Roles:** the *Roles* column lists who may call an endpoint. "Any signed-in user" means the route has no role gate of its own and either returns data scoped to the caller (for example only their own records) or applies finer rules inside the handler. A wrong role gets \`403\`.
- **Request and response bodies** are JSON, except \`POST /api/complaints\` (multipart form data with an optional \`photo\` file) and the CSV/PDF downloads.
- **Errors** always look like \`{ "error": "Readable message", "fields": { "fieldName": "Problem" } }\`. \`fields\` appears on validation errors (HTTP 400).
- **Status codes:** 200 OK, 201 Created, 400 validation, 401 not signed in, 403 not allowed, 404 not found, 409 conflict (for example a booking clash or an action that is not valid in the current state).
- **Times** are ISO-8601 UTC strings. The UI shows them in the campus time zone.

`;
for (const key of order) {
  const f = `${key}.js`;
  if (!files.includes(f)) continue;
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  const lines = src.split('\n');
  // resolve role constants such as `const APPROVERS = ['campus_admin', 'hod']`
  const consts = {};
  for (const c of src.matchAll(/const ([A-Z_]+) = \[([^\]]*)\];/g)) consts[c[1]] = c[2].split(',').map((x) => x.trim().replace(/['"]/g, '')).filter(Boolean);
  const rows = [];
  lines.forEach((line, i) => {
    const m = line.match(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'(.*)/);
    if (!m) return;
    const roles = (m[3].match(/allow\(([^)]*)\)/) || [])[1];
    const list = roles ? roles.split(',').flatMap((r) => { const t = r.trim().replace(/^\.\.\./, ''); return consts[t] || [t.replace(/['"]/g, '')]; }).filter(Boolean) : [];
    let desc = '';
    for (let j = i - 1; j >= 0 && /^\s*\/\//.test(lines[j]); j--) desc = lines[j].replace(/^\s*\/\/\s?/, '') + ' ' + desc;
    if (/^-{3,}/.test(desc.trim())) desc = '';
    rows.push({ method: m[1].toUpperCase(), url: '/api' + (key === 'auth' ? '/auth' : '') + m[2], roles: roles ? (list.join(', ') || 'see source') : (key === 'auth' && ['/login', '/logout'].includes(m[2]) ? 'Public' : 'Any signed-in user'), desc: desc.trim() });
  });
  md += `## ${title[key]}\n\n| Method | Endpoint | Roles | Notes |\n|---|---|---|---|\n`;
  for (const r of rows) md += `| ${r.method} | \`${r.url}\` | ${r.roles.replace(/_/g, ' ')} | ${r.desc} |\n`;
  md += '\n';
}
md += `## Role names

\`super_admin\`, \`campus_admin\`, \`hod\`, \`faculty\`, \`student\`, \`security\`, \`maintenance\`, \`event_coordinator\`.

## Example: request a gate pass

\`\`\`http
POST /api/gatepasses
Content-Type: application/json
Cookie: campusops_token=...

{ "type": "personal", "reason": "Doctor appointment",
  "out_at": "2026-12-03T09:30:00.000Z", "expected_return_at": "2026-12-03T13:00:00.000Z",
  "lat": 12.9559, "lng": 80.1452 }
\`\`\`

\`201 { "id": 12 }\`, or \`403 { "error": "You appear to be 842 m from the campus fence..." }\` when the student is outside the boundary.

## Example: validation error

\`\`\`json
{ "error": "Please fix the highlighted fields.", "fields": { "late_date": "Enter a valid date" } }
\`\`\`
`;
fs.writeFileSync('docs/API.md', md);
console.log('docs/API.md written,', (md.match(/^\| (GET|POST|PUT|PATCH|DELETE)/gm) || []).length, 'endpoints');
