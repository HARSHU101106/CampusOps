import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { pool } from './db.js';
import { migrate } from '../db/migrate.js';
import { auth } from './middleware/auth.js';
import { errorHandler } from './errors.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import settingsRoutes from './routes/settings.js';
import notificationRoutes from './routes/notifications.js';
import latecomerRoutes from './routes/latecomers.js';
import roomRoutes from './routes/rooms.js';
import bookingRoutes from './routes/bookings.js';
import gatePassRoutes, { notifyOverdue } from './routes/gatepasses.js';
import eventRoutes from './routes/events.js';
import complaintRoutes from './routes/complaints.js';
import dashboardRoutes from './routes/dashboard.js';
import timetableRoutes from './routes/timetable.js';
import groupRoutes from './routes/groups.js';
import resultRoutes from './routes/results.js';
import announcementRoutes from './routes/announcements.js';
import adminRoutes from './routes/admin.js';

export const app = express();
app.set('trust proxy', 1);
app.use(
  helmet({
    // HTTPS-only protections are switched on in production; on http://localhost they would block the app.
    // OpenStreetMap blocks tile requests that carry no Referer, so send the site origin (helmet's default is no-referrer).
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    strictTransportSecurity: config.isProd,
    contentSecurityPolicy: {
      directives: {
        upgradeInsecureRequests: config.isProd ? [] : null,
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
        connectSrc: ["'self'"],
        mediaSrc: ["'self'", 'blob:'],
      },
    },
  })
);
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

app.get('/api/health', async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({ ok: true });
});

app.use('/api/auth', authRoutes);
// Everything below needs a signed-in user. Each router then applies its own role rules.
app.use('/api', auth);
app.use('/api', userRoutes);
app.use('/api', settingsRoutes);
app.use('/api', notificationRoutes);
app.use('/api', dashboardRoutes);
app.use('/api', latecomerRoutes);
app.use('/api', roomRoutes);
app.use('/api', bookingRoutes);
app.use('/api', gatePassRoutes);
app.use('/api', eventRoutes);
app.use('/api', complaintRoutes);
app.use('/api', timetableRoutes);
app.use('/api', groupRoutes);
app.use('/api', resultRoutes);
app.use('/api', announcementRoutes);
app.use('/api', adminRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// In production the built React app is served by this same server.
if (fs.existsSync(path.join(config.clientDist, 'index.html'))) {
  app.use(express.static(config.clientDist));
  app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.clientDist, 'index.html')));
}
app.use(errorHandler);

if (process.env.NODE_ENV !== 'test') {
  await migrate(); // bring the database up to date before serving requests
  app.listen(config.port, () => console.log(`CampusOps API running on http://localhost:${config.port}`));
  setInterval(() => notifyOverdue().catch((e) => console.error('overdue job failed:', e.message)), 5 * 60 * 1000);
}
