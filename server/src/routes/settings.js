import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { config } from '../config.js';
import { parse } from '../errors.js';
import { allow } from '../middleware/auth.js';
import { audit } from '../lib/notify.js';

const router = Router();

export async function getFence() {
  const { rows } = await query("SELECT value FROM settings WHERE key = 'geofence'");
  return rows[0]?.value || null;
}

router.get('/settings', async (_req, res) => {
  res.json({
    geofence: await getFence(),
    demoMode: config.demoMode,
    campusName: config.campusName,
    lateThreshold: config.lateThreshold,
    lateWindowDays: config.lateWindowDays,
  });
});

router.put('/settings/geofence', allow('super_admin'), async (req, res) => {
  const f = parse(
    z.object({
      lat: z.coerce.number().min(-90).max(90),
      lng: z.coerce.number().min(-180).max(180),
      radius_m: z.coerce.number().min(50, 'Radius must be at least 50 m').max(5000, 'Radius must be 5000 m or less'),
    }),
    req.body
  );
  await query(
    `INSERT INTO settings (key, value) VALUES ('geofence', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [f]
  );
  audit(req.user.id, 'update_geofence', 'settings', null, f);
  res.json({ geofence: f });
});

export default router;
