import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, readBytes } from '../lib/access';
import type { Database } from './poems';

type Mode = 'test' | 'live';
type Settings = { mode: Mode; url: string; link_id: string; secret: string; enabled: number };
export function stripeMode(mode: unknown): Mode {
  if (mode !== 'test' && mode !== 'live') throw new AppError(400, 'Mod Stripe invalid.');
  return mode;
}

function key() {
  const hex = process.env.POETIO_STRIPE_CONFIG_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new AppError(503, 'Cheia de criptare lipsește pe server.');
  return Buffer.from(hex, 'hex');
}
function seal(mode: Mode, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(mode));
  const bytes = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
}
function openSecret(row: Settings) {
  const data = Buffer.from(row.secret, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(row.mode));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8');
}
async function config(db: Database, mode: Mode) {
  const row = await db.prepare('SELECT * FROM stripe_settings WHERE mode=?').bind(mode).first<Settings>();
  const url =
    mode === 'live'
      ? (await db.prepare("SELECT value FROM shop_settings WHERE key='registration_url'").first<{ value: string }>())
          ?.value || ''
      : row?.url || '';
  const active = !!(row?.enabled && url && url === row.url);
  return { row, url, active };
}
export async function automaticPayments(db: Database) {
  const { active, row } = await config(db, 'live');
  if (!active || !row) return false;
  try {
    return !!openSecret(row);
  } catch {
    return false;
  }
}
export async function stripeAdmin(db: Database, mode: Mode, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new AppError(400, 'Pagină invalidă.');
  const { row, url, active } = await config(db, mode);
  let configured = false;
  if (row) {
    try {
      configured = !!openSecret(row);
    } catch {
      /* Require a replacement after a key change. */
    }
  }
  const trial =
    mode === 'test'
      ? await db
          .prepare('SELECT seq,reference,paid_at AS paidAt FROM stripe_trials ORDER BY seq DESC LIMIT 1')
          .first<{ seq: number; reference: string; paidAt: number | null }>()
      : null;
  const rows = (
    await db
      .prepare(
        `SELECT p.seq,p.mode,p.amount,p.currency,p.confirmed_at AS confirmedAt,r.username AS email,t.seq AS trial,p.session_id AS session
 FROM stripe_payments p LEFT JOIN readers r ON r.id=p.reader_id LEFT JOIN stripe_trials t ON t.reference=p.trial
 WHERE p.mode IN (?,?) ORDER BY p.seq DESC LIMIT 21 OFFSET ?`,
      )
      .bind(mode, mode === 'test' ? 'simulation' : mode, offset)
      .all<{
        seq: number;
        mode: string;
        amount: number;
        currency: string;
        confirmedAt: number;
        email: string | null;
        trial: number | null;
        session: string;
      }>()
  ).results;
  return {
    mode,
    url,
    active: active && configured,
    configured,
    changed: !!row && url !== row.url,
    linkId: row?.link_id || '',
    trial,
    rows: rows.slice(0, 20),
    more: rows.length > 20,
  };
}
export type StripeAdmin = Awaited<ReturnType<typeof stripeAdmin>>;
export async function readerPayments(db: Database, id: string) {
  return (
    await db
      .prepare(
        "SELECT amount,currency,confirmed_at AS confirmedAt FROM stripe_payments WHERE reader_id=? AND mode='live' ORDER BY seq DESC",
      )
      .bind(id)
      .all<{ amount: number; currency: string; confirmedAt: number }>()
  ).results;
}

export async function changeStripe(db: Database, data: Record<string, unknown>) {
  const mode = stripeMode(data?.mode);
  if (mode === 'test' && data.action === 'start') {
    await db
      .prepare('INSERT INTO stripe_trials(reference) VALUES (?)')
      .bind('trial_' + randomUUID())
      .run();
    return;
  }
  if (mode === 'test' && data.action === 'simulate') {
    const trial = await db
      .prepare('SELECT reference,paid_at FROM stripe_trials ORDER BY seq DESC LIMIT 1')
      .first<{ reference: string; paid_at: number | null }>();
    if (!trial || trial.reference !== data.reference || trial.paid_at !== null)
      throw new AppError(409, 'Începe un test nou.');
    await simulate(db, trial.reference);
    return;
  }
  if (data.action === 'disable') {
    await db.prepare('UPDATE stripe_settings SET enabled=0 WHERE mode=?').bind(mode).run();
    return;
  }
  if (data.action !== 'enable') throw new AppError(400, 'Acțiune necunoscută.');
  const { row, url } = await config(db, mode);
  const { linkId, secret } = data;
  if (
    typeof data.url !== 'string' ||
    (mode === 'test'
      ? !/^https:\/\/buy\.stripe\.com\/test_[a-zA-Z0-9_-]{1,200}$/.test(data.url)
      : !url || url !== data.url)
  )
    throw new AppError(400, 'Verifică linkul de plată pentru acest mod și reîncarcă pagina.');
  if (typeof linkId !== 'string' || !/^plink_[a-zA-Z0-9]{6,128}$/.test(linkId))
    throw new AppError(400, 'Copiază ID-ul Payment Link din Stripe (plink_…).');
  if (typeof secret !== 'string' || (!secret && !row) || (secret && !/^whsec_[a-zA-Z0-9_-]{16,200}$/.test(secret)))
    throw new AppError(400, 'Folosește secretul de semnare al acestui webhook (whsec_…).');
  const encrypted = secret ? seal(mode, secret) : row!.secret;
  if (!secret && row) openSecret(row);
  await db
    .prepare(
      `INSERT INTO stripe_settings(mode,url,link_id,secret,enabled) VALUES (?,?,?,?,1)
 ON CONFLICT(mode) DO UPDATE SET url=excluded.url,link_id=excluded.link_id,secret=excluded.secret,enabled=1`,
    )
    .bind(mode, data.url, linkId, encrypted)
    .run();
}

function signature(secret: string, time: string, body: Uint8Array) {
  return createHmac('sha256', secret)
    .update(time + '.')
    .update(body)
    .digest();
}

async function processEvent(db: Database, request: Request, mode: Mode | 'simulation', link: string, secret: string) {
  const bytes = await readBytes(request, 262144);
  const entries = (request.headers.get('stripe-signature') || '').split(',').map(v => v.trim());
  const time = entries.find(v => v.startsWith('t='))?.slice(2) || '';
  const digest = signature(secret, time, bytes);
  if (
    !/^\d{10}$/.test(time) ||
    Math.abs(Math.floor(Date.now() / 1000) - Number(time)) > 300 ||
    !entries.some(v => /^v1=[a-f0-9]{64}$/i.test(v) && timingSafeEqual(digest, Buffer.from(v.slice(3), 'hex')))
  )
    throw new AppError(400, 'Semnătură Stripe invalidă.');
  let event;
  try {
    event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new AppError(400, 'Eveniment invalid.');
  }
  const live = mode === 'live';
  const session = event?.data?.object;
  if (
    event?.object !== 'event' ||
    typeof event.id !== 'string' ||
    !/^evt_[a-zA-Z0-9]{1,128}$/.test(event.id) ||
    event.livemode !== live
  )
    throw new AppError(400, 'Eveniment Stripe invalid.');
  if (
    !['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) ||
    session?.object !== 'checkout.session' ||
    session.payment_link !== link ||
    session.payment_status !== 'paid'
  )
    return;
  if (
    session.livemode !== live ||
    session.mode !== 'payment' ||
    session.amount_total !== 5000 ||
    session.currency !== 'ron' ||
    typeof session.id !== 'string' ||
    !(live ? /^cs_live_[a-zA-Z0-9]{1,200}$/ : /^cs_test_[a-zA-Z0-9]{1,200}$/).test(session.id)
  )
    throw new AppError(400, 'Verifică modul, suma și moneda plății.');
  const ref = session.client_reference_id;
  if (typeof ref !== 'string' || !(live ? /^[0-9a-f-]{36}$/ : /^trial_[0-9a-f-]{36}$/).test(ref))
    throw new AppError(400, 'Referință invalidă.');
  const now = Date.now();
  // Unique constraints and changes() prevent a retry re-granting a manually revoked role.
  const target = live ? 'readers' : 'stripe_trials';
  const field = live ? 'id' : 'reference';
  await db.batch([
    db
      .prepare(
        `INSERT INTO stripe_payments(mode,event_id,session_id,amount,currency,confirmed_at,${live ? 'reader_id' : 'trial'})
 SELECT ?,?,?,?,?,?,${field} FROM ${target} WHERE ${field}=? ON CONFLICT DO NOTHING`,
      )
      .bind(mode, event.id, session.id, session.amount_total, session.currency, now, ref),
    db.prepare(`UPDATE ${target} SET paid_at=? WHERE changes()=1 AND ${field}=? AND paid_at IS NULL`).bind(now, ref),
  ]);
  if (!(await db.prepare('SELECT 1 FROM stripe_payments WHERE session_id=? AND mode=?').bind(session.id, mode).first()))
    throw new AppError(400, 'Contul nu a fost găsit.');
}

export async function stripeWebhook(db: Database, request: Request, mode: Mode) {
  const { active, row } = await config(db, mode);
  if (!active || !row) throw new AppError(503, 'Webhook inactiv.');
  await processEvent(db, request, mode, row.link_id, openSecret(row));
}

// Internal exercise only. No public webhook accepts this mode, key or payload.
async function simulate(db: Database, reference: string) {
  const secret = randomBytes(32).toString('hex');
  const time = String(Math.floor(Date.now() / 1000));
  const id = reference.slice(6).replaceAll('-', '');
  const body = JSON.stringify({
    object: 'event',
    id: 'evt_sim' + id,
    livemode: false,
    type: 'checkout.session.completed',
    data: {
      object: {
        object: 'checkout.session',
        id: 'cs_test_sim' + id,
        livemode: false,
        payment_link: 'simulation',
        payment_status: 'paid',
        mode: 'payment',
        currency: 'ron',
        amount_total: 5000,
        client_reference_id: reference,
      },
    },
  });
  const signed = signature(secret, time, new TextEncoder().encode(body)).toString('hex');
  await processEvent(
    db,
    new Request('https://localhost/', {
      method: 'POST',
      body,
      headers: { 'stripe-signature': `t=${time},v1=${signed}` },
    }),
    'simulation',
    'simulation',
    secret,
  );
}
