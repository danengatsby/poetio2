import { randomUUID } from 'node:crypto';
import { grant } from './membership';
import { AppError } from '../lib/access';
import type { Database } from './poems';
import { emailLimit, type ReaderRole } from '../lib/reader';

export type AccountSummary = {
  id: string;
  email: string;
  givenName: string | null;
  familyName: string | null;
  createdAt: number;
  paidAt: number | null;
  role: ReaderRole;
};
export async function listReaders(db: Database, query: string, offset: number) {
  const search = query.trim().normalize('NFKC').toLowerCase();
  if (!Number.isSafeInteger(offset) || offset < 0 || search.length > emailLimit)
    throw new AppError(400, 'Filtru nevalid.');
  const rows = await db
    .prepare(
      `SELECT id, username AS email, given_name AS givenName,family_name AS familyName,
  created_at AS createdAt, paid_at AS paidAt, CASE WHEN paid_at IS NULL THEN 'free' ELSE 'paid' END AS role
  FROM readers WHERE instr(name_key,?)>0 OR id=? ORDER BY created_at DESC,id LIMIT 26 OFFSET ?`,
    )
    .bind(search, search, offset)
    .all<AccountSummary>();
  return { readers: rows.results.slice(0, 25), hasMore: rows.results.length > 25 };
}

// A reader can only move between Free and Paid. Owner authentication is independent.
export async function setReaderRole(db: Database, data: unknown) {
  if (!data || typeof data !== 'object') throw new AppError(400, 'Cerere nevalidă.');
  const { id, role, paidAt } = data as Record<string, unknown>;
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(id) ||
    (role !== 'paid' && role !== 'free') ||
    (paidAt !== null && (typeof paidAt !== 'number' || !Number.isSafeInteger(paidAt))) ||
    (role === 'paid') !== (paidAt === null)
  )
    throw new AppError(400, 'Schimbare de cont nevalidă.');
  if (role === 'paid') {
    const fields = data as Record<string, unknown>;
    if (fields.gift === true) return grant(db, id);
    const ref = typeof fields.session === 'string' ? fields.session.trim() : '';
    const intent = typeof fields.intent === 'string' ? fields.intent.trim() : '';
    if (ref && !/^cs_live_[a-zA-Z0-9]{1,200}$/.test(ref)) throw new AppError(400, 'Sesiune Stripe incorectă.');
    if (intent && !/^pi_[a-zA-Z0-9]{1,200}$/.test(intent)) throw new AppError(400, 'Referință plată incorectă.');
    const now = Date.now(),
      uid = 'manual_' + randomUUID();
    const writes = (await db.batch([
      db
        .prepare(
          `INSERT INTO stripe_payments(mode,source,session_id,event_id,reader_id,intent,amount,currency,confirmed_at)
      SELECT 'live','manual',?,?,id,?,5000,'ron',? FROM readers WHERE id=? AND paid_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM stripe_payments WHERE reader_id=? AND amount>refunded AND mode='live')
      ON CONFLICT DO NOTHING`,
        )
        .bind(ref || uid, uid, intent || null, now, id, id),
      db.prepare('UPDATE readers SET paid_at=? WHERE changes()=1 AND id=?').bind(now, id),
      db.prepare("UPDATE checkouts SET state='confirmed',url=NULL WHERE changes()=1 AND reader_id=?").bind(id),
    ])) as { meta: { changes: number } }[];
    if (!writes[0].meta.changes) throw new AppError(409, 'Cont modificat sau plată deja înregistrată.');
    return;
  }
  const result = await db
    .prepare('UPDATE readers SET paid_at=? WHERE id=? AND paid_at IS ?')
    .bind(null, id, paidAt)
    .run();
  if (!result.meta.changes) throw new AppError(409, 'Contul a fost modificat sau șters. Reîncarcă lista.');
}
