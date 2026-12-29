import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

if (isProd && (!process.env.JWT_SECRET || /^change-me/i.test(process.env.JWT_SECRET) || process.env.JWT_SECRET.length < 24)) {
  throw new Error('Set JWT_SECRET to a long random value (at least 24 characters) before running in production.');
}

export const config = {
  isProd,
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://campusops:campusops@localhost:5432/campusops',
  dbSsl: process.env.DB_SSL === 'true',
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  tz: process.env.CAMPUS_TZ || 'Asia/Kolkata',
  campusName: process.env.CAMPUS_NAME || 'SDNB Vaishnav College for Women (Autonomous), Chromepet',
  demoMode: process.env.DEMO_MODE === 'true',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  uploadDir: path.resolve(here, '..', process.env.UPLOAD_DIR || 'uploads'),
  clientDist: path.resolve(here, '..', '..', 'client', 'dist'),
  lateThreshold: Number(process.env.LATE_THRESHOLD || 3), // repeat offender after N late arrivals
  lateWindowDays: Number(process.env.LATE_WINDOW_DAYS || 30),
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'SDNBVC CampusOps <no-reply@sdnbvc.edu.in>',
  },
};
