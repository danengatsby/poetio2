import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AppError, isOwnerRequest } from '../lib/access';
import { createRateLimit } from '../lib/rate-limit';
import { currentReader } from './readers';
import type { Database } from './poems';

const digest = (s: string) => createHash('sha256').update(s.trim().toUpperCase()).digest('hex');
const bad = () => new AppError(400, 'invalid');
const usage = createRateLimit(50, 60000);
export async function requireMember(db: Database, request: Request) {
  if (isOwnerRequest(request)) return;
  const reader = await currentReader(db, request.headers.get('cookie'));
  if (reader?.role !== 'paid') throw new AppError(403, 'Comentariile sunt disponibile cu un cont Paid.');
  const verified = await db
    .prepare('SELECT verified_at FROM readers WHERE id=?')
    .bind(reader.reference)
    .first<{ verified_at: number | null }>();
  if (!verified?.verified_at) throw new AppError(403, 'Confirmă emailul pentru a comenta.');
}
export async function membership(db: Database, id: string) {
  const row = await db
    .prepare('SELECT verified_at IS NOT NULL AS verified, paid_at FROM readers WHERE id=?')
    .bind(id)
    .first<{ verified: number; paid_at: number | null }>();
  const state = await db.prepare('SELECT state FROM checkouts WHERE reader_id=?').bind(id).first<{ state: string }>();
  const grant = await db
    .prepare(
      "SELECT source FROM stripe_payments WHERE reader_id=? AND confirmed_at=? AND mode='live' ORDER BY seq DESC LIMIT 1",
    )
    .bind(id, row?.paid_at ?? null)
    .first<{ source: string }>();
  return {
    verified: !!row?.verified,
    state: state?.state || '',
    gift: ['grant', 'promo'].includes(grant?.source || ''),
  };
}
export async function newGift(db: Database) {
  const code = randomBytes(10).toString('hex').toUpperCase();
  await db
    .prepare('INSERT INTO reader_gifts(digest,expires) VALUES (?,?)')
    .bind(digest(code), Date.now() + 30 * 86400000)
    .run();
  return code;
}
export async function grant(db: Database, id: string, promo?: string) {
  const now = Date.now();
  const source = promo === undefined ? 'grant' : 'promo';
  if (promo !== undefined) {
    if (!usage.allows(id)) throw new AppError(429, 'limit');
    usage.record(id);
  }
  const uid = randomUUID();
  const result = (await db.batch([
    db
      .prepare(
        `INSERT INTO stripe_payments(mode,source,session_id,event_id,reader_id,amount,currency,confirmed_at)
 SELECT 'live',?,?,?,id,0,'ron',? FROM readers WHERE id=? AND paid_at IS NULL
 AND NOT EXISTS (SELECT 1 FROM checkouts WHERE reader_id=readers.id AND state IN ('pending','processing','creating'))
 ${promo === undefined ? '' : 'AND verified_at IS NOT NULL AND EXISTS (SELECT 1 FROM reader_gifts WHERE digest=? AND used IS NULL AND expires>?)'}`,
      )
      .bind(source, uid, uid, now, id, ...(promo === undefined ? [] : [digest(promo), now])),
    db.prepare('UPDATE readers SET paid_at=? WHERE changes()=1 AND id=?').bind(now, id),
    ...(promo === undefined
      ? []
      : [db.prepare('UPDATE reader_gifts SET used=? WHERE changes()=1 AND digest=?').bind(now, digest(promo))]),
  ])) as { meta: { changes: number } }[];
  if (!result[0].meta.changes) throw new AppError(409, 'invalid');
}

export async function library(db: Database, id?: string) {
  const works = (
    await db
      .prepare('SELECT id,kind,title,author FROM reader_library ORDER BY created DESC')
      .all<{ id: string; kind: string; title: string; author: string }>()
  ).results;
  if (!id) return { works, tracks: [], saved: [] };
  const tracks = (
    await db
      .prepare(
        ['ro', 'en', 'fr', 'de', 'es', 'it']
          .map(
            lang =>
              `SELECT title, '${lang}' AS lang,audio_${lang}_id AS audio FROM poems WHERE audio_${lang}_id IS NOT NULL`,
          )
          .join(' UNION ') + ' ORDER BY title',
      )
      .all<{ title: string; lang: string; audio: string }>()
  ).results;
  const saved = (
    await db
      .prepare('SELECT seq,list,audio_id AS audio FROM reader_tracks WHERE reader_id=? ORDER BY list,seq')
      .bind(id)
      .all<{ seq: number; list: string; audio: string }>()
  ).results;
  return { works, tracks, saved };
}
export type Library = Awaited<ReturnType<typeof library>>;
export async function editLibrary(db: Database, data: Record<string, unknown>, reader?: string) {
  const text = (k: string, max: number) => {
    const v = data[k];
    if (typeof v !== 'string' || !v.trim() || v.length > max) throw bad();
    return v.trim();
  };
  if (data.action === 'read') {
    const work = await db
      .prepare('SELECT body FROM reader_library WHERE id=?')
      .bind(text('id', 40))
      .first<{ body: string }>();
    if (!work) throw bad();
    return work;
  }
  if (reader) {
    if (data.action === 'remove' && typeof data.seq === 'number')
      await db.prepare('DELETE FROM reader_tracks WHERE reader_id=? AND seq=?').bind(reader, data.seq).run();
    else if (data.action === 'add') {
      const audio = text('audio', 80);
      const name = text('list', 50);
      if (!(await library(db, reader)).tracks.some(t => t.audio === audio)) throw bad();
      const added = await db
        .prepare(
          `INSERT INTO reader_tracks(reader_id,list,audio_id) SELECT ?,?,?
 WHERE NOT EXISTS (SELECT 1 FROM reader_tracks WHERE reader_id=? AND list=? AND audio_id=?)
 AND (SELECT count(*) FROM reader_tracks WHERE reader_id=?)<500`,
        )
        .bind(reader, name, audio, reader, name, audio, reader)
        .run();
      if (!added.meta.changes) throw bad();
    } else throw bad();
  } else if (data.action === 'publish' && (data.kind === 'poem' || data.kind === 'book')) {
    await db
      .prepare('INSERT INTO reader_library(id,kind,title,author,body,created) VALUES(?,?,?,?,?,?)')
      .bind(randomUUID(), data.kind, text('title', 200), text('author', 160), text('body', 1500000), Date.now())
      .run();
  } else if (data.action === 'withdraw')
    await db.prepare('DELETE FROM reader_library WHERE id=?').bind(text('id', 40)).run();
  else throw bad();
  return library(db, reader);
}
