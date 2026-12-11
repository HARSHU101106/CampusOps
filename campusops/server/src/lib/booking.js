import { query } from '../db.js';

/** Returns the first APPROVED booking that overlaps [start, end) in this room, or null. */
export async function findClash(db, roomId, start, end, excludeId = null) {
  const { rows } = await (db || { query }).query(
    `SELECT b.id, b.purpose, b.start_at, b.end_at
       FROM bookings b
      WHERE b.room_id = $1 AND b.status = 'approved'
        AND b.start_at < $3 AND b.end_at > $2
        AND ($4::int IS NULL OR b.id <> $4)
      ORDER BY b.start_at LIMIT 1`,
    [roomId, start, end, excludeId]
  );
  return rows[0] || null;
}
