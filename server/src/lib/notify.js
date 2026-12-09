import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { pool } from '../db.js';

let transporter = null;
function getTransporter() {
  if (!config.smtp.host) return null;
  transporter ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  return transporter;
}

async function emailUsers(ids, title, body) {
  const t = getTransporter();
  if (!t) return;
  const { rows } = await pool.query('SELECT email FROM users WHERE id = ANY($1::int[]) AND active', [ids]);
  await Promise.allSettled(
    rows.map((r) => t.sendMail({ from: config.smtp.from, to: r.email, subject: `CampusOps: ${title}`, text: body || title }))
  );
}

/** In-app notification for each user id, plus an email when SMTP is configured. */
export async function notify(userIds, { title, body = '', link = null }, db = pool) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (!ids.length) return;
  await db.query(
    'INSERT INTO notifications (user_id, title, body, link) SELECT unnest($1::int[]), $2, $3, $4',
    [ids, title, body, link]
  );
  emailUsers(ids, title, body).catch((e) => console.error('email failed:', e.message));
}

/** Ids of everyone who can approve things for a department: all campus admins + the department's HODs. */
export async function approverIds(departmentId, db = pool) {
  const { rows } = await db.query(
    `SELECT id FROM users WHERE active AND (role = 'campus_admin' OR (role = 'hod' AND department_id = $1))`,
    [departmentId]
  );
  return rows.map((r) => r.id);
}

export async function audit(userId, action, entity, entityId, meta = null) {
  try {
    await pool.query('INSERT INTO audit_logs (user_id, action, entity, entity_id, meta) VALUES ($1,$2,$3,$4,$5)', [
      userId, action, entity, entityId, meta,
    ]);
  } catch (e) {
    console.error('audit failed:', e.message);
  }
}
