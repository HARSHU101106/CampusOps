// Usage: npm run db:fence -- <latitude> <longitude> <radius_in_metres>
// Example: npm run db:fence -- 12.9559 80.1452 250
import { pool } from '../src/db.js';

const [lat, lng, radius] = process.argv.slice(2).map(Number);
if (![lat, lng, radius].every(Number.isFinite) || radius < 50 || radius > 5000) {
  console.error('Usage: npm run db:fence -- <latitude> <longitude> <radius 50-5000>');
  process.exit(1);
}
await pool.query(`INSERT INTO settings (key, value) VALUES ('geofence', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [{ lat, lng, radius_m: radius }]);
console.log(`Campus boundary set to ${lat}, ${lng} with radius ${radius} m`);
await pool.end();
