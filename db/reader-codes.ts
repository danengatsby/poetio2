import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Database } from './poems';
import { AppError } from '../lib/access';
import { createRateLimit } from '../lib/rate-limit';
import { readerEmail } from '../lib/reader';

const sends = createRateLimit(8, 15 * 60000);
const ttl = 15 * 60000;
type Purpose = 'verify' | 'reset';
export function issueCode(db: Database, id: string, purpose: Purpose, now: number) {
  return db
    .prepare(
      `INSERT INTO reader_codes(id,reader_id,purpose,created)
 SELECT ?,id,?,? FROM readers WHERE id=? AND NOT EXISTS
 (SELECT 1 FROM reader_codes WHERE reader_id=? AND purpose=? AND created>?)`,
    )
    .bind(randomUUID(), purpose, now, id, id, purpose, now - 60000);
}
export async function requestCode(db: Database, email: unknown, ip: string, reader?: string) {
  const now = Date.now();
  if (!sends.allows(ip || 'unknown')) throw new AppError(429, 'limit');
  sends.record(ip || 'unknown');
  const row = reader
    ? { id: reader }
    : await db
        .prepare('SELECT id FROM readers WHERE name_key=?')
        .bind(readerEmail(email).toLowerCase())
        .first<{ id: string }>();
  await db
    .prepare('DELETE FROM reader_codes WHERE created<=?')
    .bind(now - ttl)
    .run();
  if (row) await issueCode(db, row.id, reader ? 'verify' : 'reset', now).run();
}
// The SMTP worker derives the same short-lived code. No reusable code is stored.
export function emailCode(id: string) {
  const key = process.env.POETIO_EMAIL_CODE_KEY;
  if (!key || !/^[a-f0-9]{64}$/.test(key)) throw new AppError(503, 'offline');
  return createHmac('sha256', key).update(id).digest('hex').slice(0, 10).toUpperCase();
}
export async function checkCode(db: Database, reader: string, purpose: Purpose, input: unknown) {
  const row = await db
    .prepare('SELECT id,created,attempts FROM reader_codes WHERE reader_id=? AND purpose=? ORDER BY seq DESC LIMIT 1')
    .bind(reader, purpose)
    .first<{ id: string; created: number; attempts: number }>();
  const value = typeof input === 'string' ? input.trim().toUpperCase() : '';
  if (!row || row.attempts >= 5 || row.created <= Date.now() - ttl) return null;
  if (!/^[A-F0-9]{10}$/.test(value) || !timingSafeEqual(Buffer.from(value), Buffer.from(emailCode(row.id)))) {
    await db.prepare('UPDATE reader_codes SET attempts=attempts+1 WHERE id=?').bind(row.id).run();
    return null;
  }
  return row.id;
}
export async function verifyEmail(db: Database, id: string, code: unknown) {
  const key = await checkCode(db, id, 'verify', code);
  if (!key) throw new AppError(400, 'credentials');
  const result = (await db.batch([
    db
      .prepare(
        "UPDATE readers SET verified_at=? WHERE id=? AND ?=(SELECT id FROM reader_codes WHERE reader_id=? AND purpose='verify' ORDER BY seq DESC LIMIT 1)",
      )
      .bind(Date.now(), id, key, id),
    db.prepare("DELETE FROM reader_codes WHERE reader_id=? AND purpose='verify' AND changes()=1").bind(id),
  ])) as { meta: { changes: number } }[];
  if (!result[0].meta.changes) throw new AppError(400, 'credentials');
}
