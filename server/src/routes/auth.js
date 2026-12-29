import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { HttpError, parse } from '../errors.js';
import { auth, setSession, COOKIE } from '../middleware/auth.js';
import { audit } from '../lib/notify.js';

const router = Router();

const demoEmailDomains = ['campus.test', 'sdnbvc.edu.in'];
const canonicalLoginEmail = (email) => {
  const normalized = String(email || '').trim().toLowerCase();
  const separator = normalized.lastIndexOf('@');
  return separator >= 0 && demoEmailDomains.includes(normalized.slice(separator + 1))
    ? `${normalized.slice(0, separator)}@sdnbvc.edu.in`
    : normalized;
};
const loginEmailCandidates = (email) => {
  if (!demoEmailDomains.some((domain) => email.endsWith(`@${domain}`))) return [email];
  const canonical = canonicalLoginEmail(email);
  const alias = canonical === email
    ? `${email.slice(0, email.lastIndexOf('@'))}@campus.test`
    : canonical;
  return [email, alias];
};

// Brute-force protection. Only FAILED attempts count, and the count is per person (network address + email),
// because a whole college shares one public address and must not lock each other out.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${canonicalLoginEmail(req.body?.email)}`,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many failed sign-in attempts for this account. Please wait 15 minutes and try again.' },
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, 'Enter your email'),
  password: z.string().min(1, 'Enter your password'),
});

router.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const emailCandidates = loginEmailCandidates(email);
  const { rows } = await query(
    `SELECT u.*, d.name AS department_name FROM users u LEFT JOIN departments d ON d.id = u.department_id
      WHERE lower(u.email) = ANY($1::text[]) AND u.active
      ORDER BY array_position($1::text[], lower(u.email))
      LIMIT 1`,
    [emailCandidates]
  );
  const user = rows[0];
  // Same message for unknown email and wrong password so accounts cannot be probed.
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HttpError(401, 'Email or password is incorrect.');
  }
  setSession(res, user);
  audit(user.id, 'login', 'user', user.id);
  const { password_hash, ...safe } = user;
  res.json({ user: safe });
});

router.post('/logout', (_req, res) => {
  res.clearCookie(COOKIE);
  res.json({ ok: true });
});

router.get('/me', auth, (req, res) => res.json({ user: req.user }));

const pwSchema = z.object({
  current: z.string().min(1, 'Enter your current password'),
  next: z.string().min(8, 'New password must be at least 8 characters').max(72, 'Password is too long'),
});

router.post('/change-password', auth, async (req, res) => {
  const { current, next } = parse(pwSchema, req.body);
  const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (!(await bcrypt.compare(current, rows[0].password_hash))) {
    throw new HttpError(400, 'Current password is incorrect.', { current: 'Current password is incorrect' });
  }
  await query('UPDATE users SET password_hash = $1 WHERE id = $2', [await bcrypt.hash(next, 10), req.user.id]);
  audit(req.user.id, 'change_password', 'user', req.user.id);
  res.json({ ok: true });
});

export default router;
