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
  const result = await db
    .prepare('UPDATE readers SET paid_at=? WHERE id=? AND paid_at IS ?')
    .bind(role === 'paid' ? Date.now() : null, id, paidAt)
    .run();
  if (!result.meta.changes) throw new AppError(409, 'Contul a fost modificat sau șters. Reîncarcă lista.');
}
