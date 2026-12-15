import { checkCode } from './reader-codes';
import { conversionEvent } from './conversion';
import { argon2, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, isOwnerEmail } from '../lib/access';
import { createRateLimit } from '../lib/rate-limit';
import { personalName, readerEmail, validPassword, type Reader } from '../lib/reader';
import { MAX_IMPORTED_FAVORITES } from '../lib/favorites';
import type { Database } from './poems';

const lifetime = 7 * 86400;
const cookieName = '__Host-poetio-reader';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const cost = { memory: 32768, passes: 3, parallelism: 1, tagLength: 32 };
const prefix = 'argon2id-v1';
const invalid = () => new AppError(401, 'credentials');
const expired = () => new AppError(401, 'expired');
const slow = () => new AppError(429, 'limit');
const limitedByIp = createRateLimit(30, 15 * 60000);
const limitedByEmail = createRateLimit(12, 10 * 60000);
const registration = createRateLimit(6, 3600000);
const edits = createRateLimit(90, 60000);
let active = 0;

async function derive(password: string, nonce: Buffer) {
  if (active >= 4) throw slow();
  active++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      argon2('argon2id', { ...cost, message: password.normalize('NFC'), nonce }, (error, result) =>
        error ? reject(error) : resolve(result),
      ),
    );
  } finally {
    active--;
  }
}
async function encode(password: string) {
  const salt = randomBytes(16);
  return [prefix, salt.toString('hex'), (await derive(password, salt)).toString('hex')].join('$');
}
async function check(password: string, stored?: string) {
  const [version, salt, key] = stored?.split('$') ?? [];
  // Use the same expensive operation for unknown names.
  const actual = await derive(password, salt ? Buffer.from(salt, 'hex') : randomBytes(16));
  return version === prefix && !!key && timingSafeEqual(actual, Buffer.from(key, 'hex'));
}

export function sessionCookie(token: string) {
  return cookieName + '=' + token + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=' + (token ? lifetime : 0);
}
function sessionHash(cookie: string | null) {
  const token = cookie
    ?.split(';')
    .map(c => c.trim())
    .find(c => c.startsWith(cookieName + '='))
    ?.slice(cookieName.length + 1);
  return token && /^[0-9a-f]{64}$/.test(token) ? hash(token) : null;
}
// Keep the existing unique login columns. Store the entered email in username and its lowercase lookup key in name_key.
type Identity = { id: string; email: string; paid_at: number | null };
async function identify(db: Database, digest: string | null) {
  if (!digest) return null;
  return db
    .prepare(
      'SELECT r.id,r.username AS email,r.paid_at FROM reader_sessions s JOIN readers r ON r.id=s.reader_id WHERE s.token_hash=? AND s.expires_at>?',
    )
    .bind(digest, Date.now())
    .first<Identity>();
}
async function profile(db: Database, reader: Identity): Promise<Reader> {
  const rows = await db
    .prepare('SELECT poem_id FROM reader_favorites WHERE reader_id=? ORDER BY saved_at DESC')
    .bind(reader.id)
    .all<{ poem_id: string }>();
  return {
    email: reader.email,
    role: reader.paid_at == null ? 'free' : 'paid',
    reference: reader.id,
    favorites: rows.results.map(row => row.poem_id),
  };
}
export async function currentReader(db: Database, cookie: string | null) {
  const identity = await identify(db, sessionHash(cookie));
  return identity ? profile(db, identity) : null;
}

type AccountResult = { reader: Reader | null; token?: string; recovery?: string };
type Row = Identity & { password_hash: string; recovery_hash: string };
type Write = { meta: { changes: number } };
function requireWrite(result: unknown) {
  if (!(result as Write[])[0].meta.changes) throw expired();
}
export async function accountAction(
  db: Database,
  data: Record<string, unknown>,
  cookie: string | null,
  ip: string,
): Promise<AccountResult> {
  const { action, password } = data;
  const digest = sessionHash(cookie);
  const session = await identify(db, digest);
  if (action === 'logout') {
    if (digest) await db.prepare('DELETE FROM reader_sessions WHERE token_hash=?').bind(digest).run();
    return { reader: null, token: '' };
  }
  const personal = action === 'favorite' || action === 'delete' || action === 'change' || action === 'changeemail';
  if (personal && (!session || session.email !== data.email)) throw expired();
  if (action === 'favorite' && session && digest) {
    if (!edits.allows(session.id)) throw slow();
    edits.record(session.id);
    if (typeof data.poem !== 'string' || data.poem.length > 64 || typeof data.saved !== 'boolean')
      throw new AppError(400, 'invalid');
    if (data.saved) {
      const added = await db
        .prepare(
          `INSERT INTO reader_favorites(reader_id,poem_id,saved_at)
 SELECT reader_id,?,? FROM reader_sessions WHERE token_hash=? AND expires_at>? AND EXISTS(SELECT 1 FROM poems WHERE id=?)
 ON CONFLICT(reader_id,poem_id) DO UPDATE SET saved_at=excluded.saved_at`,
        )
        .bind(data.poem, Date.now(), digest, Date.now(), data.poem)
        .run();
      if (!added.meta.changes) throw new AppError(404, 'invalid');
    } else
      await db
        .prepare('DELETE FROM reader_favorites WHERE reader_id=? AND poem_id=?')
        .bind(session.id, data.poem)
        .run();
    return { reader: await profile(db, session) };
  }
  if (
    action !== 'register' &&
    action !== 'login' &&
    action !== 'recover' &&
    action !== 'change' &&
    action !== 'changeemail' &&
    action !== 'delete'
  )
    throw new AppError(400, 'invalid');
  if (!personal && session) throw new AppError(409, 'expired');
  const email = readerEmail(data.email);
  const key = email.toLowerCase();
  const addr = ip || 'unknown';
  if (!limitedByIp.allows(addr) || !limitedByEmail.allows(key)) throw slow();
  limitedByIp.record(addr);
  if (!email) throw new AppError(400, 'email');
  if (action === 'register' && readerEmail(data.repeatEmail).toLowerCase() !== key)
    throw new AppError(400, 'emailMismatch');
  if (action === 'register' && data.favoritesToImport !== undefined && !Array.isArray(data.favoritesToImport))
    throw new AppError(400, 'invalid');
  if (typeof password !== 'string' || !password || password.length > 256) throw invalid();
  if (action !== 'login' && action !== 'delete' && action !== 'changeemail' && !validPassword(password))
    throw new AppError(400, 'weak');
  const now = Date.now();
  const token = randomBytes(32).toString('hex');
  const tokenHash = hash(token);
  const deadline = now + lifetime * 1000;
  const recovery = randomBytes(16).toString('hex').match(/.{4}/g)!.join('-');
  if (action === 'register') {
    const familyName = personalName(data.familyName);
    const givenName = personalName(data.givenName);
    if (!familyName || !givenName) throw new AppError(400, 'personal');
    if (!registration.allows(addr)) throw slow();
    registration.record(addr);
    const stored = await encode(password);
    if (isOwnerEmail(email)) throw new AppError(409, 'taken');
    const requestedFavorites =
      data.favoritesToImport === undefined ? [] : [...new Set(data.favoritesToImport as string[])];
    if (
      requestedFavorites.length > MAX_IMPORTED_FAVORITES ||
      requestedFavorites.some(id => typeof id !== 'string' || id.length > 64)
    )
      throw new AppError(400, 'invalid');
    const validFavorites = requestedFavorites.length
      ? (
          await db
            .prepare(`SELECT id FROM poems WHERE id IN (${requestedFavorites.map(() => '?').join(',')})`)
            .bind(...requestedFavorites)
            .all<{ id: string }>()
        ).results.map(row => row.id)
      : [];
    const id = randomUUID();
    const statements = [
      db
        .prepare(
          'INSERT INTO readers(id,username,name_key,family_name,given_name,password_hash,recovery_hash,created_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(name_key) DO NOTHING',
        )
        .bind(id, email, key, familyName, givenName, stored, hash(recovery), now),
      db
        .prepare(
          'INSERT INTO reader_sessions(token_hash,reader_id,expires_at) SELECT ?,id,? FROM readers WHERE id=? AND changes()=1',
        )
        .bind(tokenHash, deadline, id),
      conversionEvent(db, 'signup', now, true),
      ...validFavorites.map(poemId =>
        db
          .prepare(
            'INSERT INTO reader_favorites(reader_id,poem_id,saved_at) VALUES(?,?,?) ON CONFLICT(reader_id,poem_id) DO NOTHING',
          )
          .bind(id, poemId, now),
      ),
    ];
    const result = (await db.batch(statements)) as Write[];
    if (!result[0].meta.changes) throw new AppError(409, 'taken');
    return { reader: { email, favorites: validFavorites, role: 'free', reference: id }, token, recovery };
  }
  const row = await db
    .prepare('SELECT id,username AS email,paid_at,password_hash,recovery_hash FROM readers WHERE name_key=?')
    .bind(key)
    .first<Row>();
  const oldPassword = action === 'change' ? data.current : password;
  const suppliedCode = typeof data.code === 'string' ? data.code.trim().toLowerCase() : '';
  const reset =
    action === 'recover' && row && suppliedCode.length === 10
      ? await checkCode(db, row.id, 'reset', suppliedCode)
      : null;
  const ok =
    action === 'recover'
      ? !!reset ||
        timingSafeEqual(Buffer.from(hash(suppliedCode), 'hex'), Buffer.from(row?.recovery_hash ?? hash(''), 'hex'))
      : typeof oldPassword === 'string' && oldPassword.length <= 256 && (await check(oldPassword, row?.password_hash));
  if (!row || !ok || (personal && session?.id !== row.id)) {
    limitedByEmail.record(key);
    throw invalid();
  }
  if (action === 'changeemail') {
    const newEmail = readerEmail(data.newEmail);
    if (!newEmail) throw new AppError(400, 'email');
    if (isOwnerEmail(newEmail)) throw new AppError(409, 'taken');
    const existing = await db
      .prepare('SELECT id FROM readers WHERE name_key=? AND id<>?')
      .bind(newEmail.toLowerCase(), row.id)
      .first<{ id: string }>();
    if (existing) throw new AppError(409, 'taken');
    const updated = await db
      .prepare(
        'UPDATE readers SET username=?,name_key=? WHERE id=? AND password_hash=? AND recovery_hash=? AND EXISTS(SELECT 1 FROM reader_sessions WHERE reader_id=? AND token_hash=? AND expires_at>?) AND NOT EXISTS(SELECT 1 FROM readers WHERE name_key=? AND id<>?)',
      )
      .bind(
        newEmail,
        newEmail.toLowerCase(),
        row.id,
        row.password_hash,
        row.recovery_hash,
        row.id,
        digest,
        Date.now(),
        newEmail.toLowerCase(),
        row.id,
      )
      .run();
    if (!updated.meta.changes) throw new AppError(409, 'taken');
    return { reader: await profile(db, { ...row, email: newEmail }) };
  }
  if (action === 'login') {
    // A concurrent password reset must not leave the old credentials with a fresh session.
    requireWrite(
      await db.batch([
        db
          .prepare(
            'INSERT INTO reader_sessions(token_hash,reader_id,expires_at) SELECT ?,id,? FROM readers WHERE id=? AND password_hash=?',
          )
          .bind(tokenHash, deadline, row.id, row.password_hash),
      ]),
    );
    return { reader: await profile(db, row), token };
  }
  const authenticated =
    ' AND EXISTS(SELECT 1 FROM reader_sessions WHERE reader_id=readers.id AND token_hash=? AND expires_at>?)';
  if (action === 'delete') {
    const result = await db
      .prepare('DELETE FROM readers WHERE id=? AND password_hash=?' + authenticated)
      .bind(row.id, row.password_hash, digest, Date.now())
      .run();
    if (!result.meta.changes) throw expired();
    return { reader: null, token: '' };
  }
  const stored = await encode(password);
  const update = db
    .prepare(
      'UPDATE readers SET password_hash=?,recovery_hash=?, verified_at=CASE WHEN ? IS NULL THEN verified_at ELSE ? END WHERE id=? AND password_hash=? AND recovery_hash=?' +
        (reset
          ? " AND ?=(SELECT id FROM reader_codes WHERE reader_id=readers.id AND purpose='reset' ORDER BY seq DESC LIMIT 1)"
          : '') +
        (action === 'change' ? authenticated : ''),
    )
    .bind(
      stored,
      hash(recovery),
      reset,
      now,
      row.id,
      row.password_hash,
      row.recovery_hash,
      ...(reset ? [reset] : []),
      ...(action === 'change' ? [digest, Date.now()] : []),
    );
  // Bind both session mutations to this specific successful credential rotation.
  requireWrite(
    await db.batch([
      update,
      db.prepare('DELETE FROM reader_sessions WHERE reader_id=? AND changes()=1').bind(row.id),
      db
        .prepare(
          'INSERT INTO reader_sessions(token_hash,reader_id,expires_at) SELECT ?,id,? FROM readers WHERE id=? AND password_hash=?',
        )
        .bind(tokenHash, deadline, row.id, stored),
      db.prepare('DELETE FROM reader_codes WHERE reader_id=? AND changes()=1').bind(row.id),
    ]),
  );
  return { reader: await profile(db, row), token, recovery };
}
