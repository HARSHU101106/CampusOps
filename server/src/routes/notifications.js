import { Router } from 'express';
import path from 'node:path';
import { query } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

const router = Router();

router.get('/notifications', async (req, res) => {
  const { rows } = await query(
    'SELECT id, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50',
    [req.user.id]
  );
  const { rows: c } = await query('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ notifications: rows, unread: c[0].n });
});

router.get('/notifications/unread-count', async (req, res) => {
  const { rows } = await query('SELECT count(*) AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ unread: rows[0].n });
});

router.post('/notifications/read-all', async (req, res) => {
  await query('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [req.user.id]);
  res.json({ ok: true });
});

router.patch('/notifications/:id/read', async (req, res) => {
  await query('UPDATE notifications SET read_at = now() WHERE id = $1 AND user_id = $2 AND read_at IS NULL', [Number(req.params.id), req.user.id]);
  res.json({ ok: true });
});

// Complaint photos are served only to signed-in users.
router.get('/files/:name', (req, res) => {
  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/.test(req.params.name)) throw new HttpError(404, 'File not found.');
  res.sendFile(path.join(config.uploadDir, req.params.name), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'File not found.' });
  });
});

export default router;
