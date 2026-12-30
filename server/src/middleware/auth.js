import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../errors.js';

export const COOKIE = 'campusops_token';

export function setSession(res, user) {
  const token = jwt.sign({ id: user.id }, config.jwtSecret, { expiresIn: '8h' });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: 8 * 60 * 60 * 1000,
  });
}

export async function auth(req, _res, next) {
  const token = req.cookies?.[COOKIE];
  if (!token) throw new HttpError(401, 'Please sign in to continue.');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret);
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.');
  }
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.role, u.department_id, u.roll_no, u.year, u.shift, u.mentor_id, u.phone,
            d.name AS department_name
       FROM users u LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.id = $1 AND u.active`,
    [payload.id]
  );
  if (!rows[0]) throw new HttpError(401, 'This account is not available.');
  req.user = rows[0];
  next();
}

// Role gate. The server enforces this on every route, not just the menu.
export const allow = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) {
    throw new HttpError(403, 'Your role does not have access to this.');
  }
  next();
};
