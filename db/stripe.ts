import { applyRefundBalance, fetchRefunds, recordRefunds, validRefund } from './refunds';
import { conversionEvent } from './conversion';
import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { AppError, readBytes } from '../lib/access';
import type { Database } from './poems';

type Mode = 'test' | 'live';
type Settings = {
  verification_key: string | null;
  api_key: string | null;
  mode: Mode;
  url: string;
  link_id: string;
  secret: string;
  enabled: number;
};
export function stripeMode(mode: unknown): Mode {
  if (mode !== 'test' && mode !== 'live') throw new AppError(400, 'Mod Stripe invalid.');
  return mode;
}

function key() {
  const hex = process.env.POETIO_STRIPE_CONFIG_KEY || '';
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new AppError(503, 'Cheia de criptare lipsește pe server.');
  return Buffer.from(hex, 'hex');
}
function seal(mode: string, value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(mode));
  const bytes = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
}
function openSecret(row: Settings, field: 'secret' | 'api_key' | 'verification_key' = 'secret') {
  const data = Buffer.from(row[field]!, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  cipher.setAAD(Buffer.from(row.mode + (field === 'secret' ? '' : field === 'api_key' ? '-api' : '-verify')));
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
export async function liveCheckout(db: Database) {
  const { row, url, active } = await config(db, 'live');
  let ready = active && !!row;
  if (ready && row) {
    try {
      openSecret(row);
    } catch {
      ready = false;
    }
  }
  let apiKey: string | null = null;
  if (ready && row?.api_key) {
    try {
      apiKey = openSecret(row, 'api_key');
    } catch {
      ready = false;
    }
  }
  let verificationKey = apiKey;
  if (ready && row?.verification_key) {
    try {
      verificationKey = openSecret(row, 'verification_key');
    } catch {
      verificationKey = null;
    }
  }
  return { url, key: apiKey, verificationKey, linkId: row?.link_id, ready: ready && !!url };
}
export async function stripeAdmin(db: Database, mode: Mode, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new AppError(400, 'Pagină invalidă.');
  const { row, url, active } = await config(db, mode);
  const live = mode === 'live' ? await liveCheckout(db) : undefined;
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
        `SELECT p.seq,p.source,p.refunded,
 (SELECT status FROM stripe_refunds WHERE intent=p.intent ORDER BY status IN ('pending','requires_action') DESC,rowid DESC LIMIT 1) AS refundStatus,p.duplicate,p.mode,p.amount,p.intent,p.currency,p.confirmed_at AS confirmedAt,r.username AS email,t.seq AS trial,p.session_id AS session
 FROM stripe_payments p LEFT JOIN readers r ON r.id=p.reader_id LEFT JOIN stripe_trials t ON t.reference=p.trial
 WHERE p.mode IN (?,?) ORDER BY p.seq DESC LIMIT 21 OFFSET ?`,
      )
      .bind(mode, mode === 'test' ? 'simulation' : mode, offset)
      .all<{
        seq: number;
        refundStatus: string | null;
        source: string;
        refunded: number;
        duplicate: number;
        mode: string;
        amount: number;
        intent: string | null;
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
    checkoutMode:
      mode !== 'live' || !active || !configured
        ? 'inactive'
        : !live?.ready
          ? 'blocked'
          : row?.api_key
            ? 'direct'
            : 'link',
    canVerify: !!live?.verificationKey,
    configured,
    direct: !!row?.api_key,
    verification: !!row?.verification_key,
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
        "SELECT source,refunded,duplicate,amount,currency,confirmed_at AS confirmedAt FROM stripe_payments WHERE reader_id=? AND mode='live' ORDER BY seq DESC",
      )
      .bind(id)
      .all<{
        source: string;
        refunded: number;
        duplicate: number;
        amount: number;
        intent: string | null;
        currency: string;
        confirmedAt: number;
      }>()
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
  let apiKey = row?.api_key || null;
  if (mode === 'live' && data.removeKey === true) apiKey = null;
  if (mode === 'live' && data.apiKey) {
    if (typeof data.apiKey !== 'string' || !/^rk_live_[a-zA-Z0-9_]{16,220}$/.test(data.apiKey))
      throw new AppError(400, 'Folosește o cheie restricționată LIVE pentru Checkout Sessions.');
    apiKey = seal('live-api', data.apiKey);
  }
  let verificationKey = row?.verification_key || null;
  if (mode === 'live' && data.removeVerificationKey === true) verificationKey = null;
  if (mode === 'live' && data.verificationKey) {
    if (typeof data.verificationKey !== 'string' || !/^rk_live_[a-zA-Z0-9_]{16,220}$/.test(data.verificationKey))
      throw new AppError(400, 'Folosește o cheie restricționată LIVE cu acces de citire la Checkout Sessions.');
    verificationKey = seal('live-verify', data.verificationKey);
  }
  const encrypted = secret ? seal(mode, secret) : row!.secret;
  if (!secret && row) openSecret(row);
  await db
    .prepare(
      `INSERT INTO stripe_settings(mode,url,link_id,secret,enabled,api_key,verification_key) VALUES (?,?,?,?,1,?,?)
 ON CONFLICT(mode) DO UPDATE SET url=excluded.url,link_id=excluded.link_id,secret=excluded.secret,enabled=1,api_key=excluded.api_key,verification_key=excluded.verification_key`,
    )
    .bind(mode, data.url, linkId, encrypted, apiKey, verificationKey)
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
    live &&
    ['refund.created', 'refund.updated', 'refund.failed'].includes(event.type) &&
    session?.object === 'refund' &&
    session.currency === 'ron' &&
    validRefund(session)
  ) {
    if (event.type === 'refund.failed' && session.status !== 'failed') throw new AppError(400, 'Rambursare invalidă.');
    await recordRefunds(db, session.payment_intent, [session]);
    return;
  }
  if (
    live &&
    event.type === 'charge.refunded' &&
    session?.object === 'charge' &&
    session.livemode === true &&
    session.currency === 'ron' &&
    session.amount === 5000 &&
    Number.isInteger(session.amount_refunded) &&
    session.amount_refunded > 0 &&
    session.amount_refunded <= 5000 &&
    typeof session.payment_intent === 'string' &&
    /^pi_[a-zA-Z0-9]{1,200}$/.test(session.payment_intent)
  ) {
    const intent = session.payment_intent;
    const embedded = session.refunds?.data;
    if (
      Array.isArray(embedded) &&
      embedded.length &&
      session.refunds.has_more === false &&
      embedded.every(
        (r: Record<string, unknown>) =>
          r?.object === 'refund' && r.currency === 'ron' && validRefund(r) && r.payment_intent === intent,
      )
    ) {
      await recordRefunds(db, intent, embedded);
    } else {
      const { key } = await liveCheckout(db);
      if (key) {
        const items = await fetchRefunds(key, intent);
        if (items.length) await recordRefunds(db, intent, items);
      }
      // Payment Links may have no API key. Wait for the signed refund.* events.
    }
    return;
  }
  if (
    ![
      'checkout.session.completed',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'checkout.session.expired',
    ].includes(event.type) ||
    session?.object !== 'checkout.session'
  )
    return;
  const direct =
    live &&
    !session.payment_link &&
    typeof session.id === 'string' &&
    typeof session.metadata?.poetio_checkout === 'string' &&
    (await db
      .prepare(
        "SELECT 1 FROM checkouts WHERE (session=? OR (session IS NULL AND state='creating')) AND id=? AND reader_id=?",
      )
      .bind(
        session.id,
        session.metadata.poetio_checkout,
        typeof session.client_reference_id === 'string' ? session.client_reference_id : '',
      )
      .first());
  if (!direct && session.payment_link !== link) return;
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
  const attempt = direct ? session.metadata.poetio_checkout : undefined;
  if (
    session.payment_status !== 'paid' ||
    event.type === 'checkout.session.expired' ||
    event.type === 'checkout.session.async_payment_failed'
  ) {
    if (live) {
      const state =
        event.type === 'checkout.session.expired'
          ? 'cancelled'
          : event.type === 'checkout.session.async_payment_failed'
            ? 'failed'
            : 'processing';
      await db.batch([
        ...(attempt ? linkSession(db, ref, attempt, session.id, null) : []),
        db
          .prepare(
            "UPDATE checkouts SET state=?,session=?,url=NULL WHERE reader_id=? AND state IN ('pending','processing') AND (session=? OR session IS NULL)",
          )
          .bind(state, session.id, ref, session.id),
        ...(state === 'cancelled' || state === 'failed'
          ? [conversionEvent(db, 'checkout_abandoned', Date.now(), true)]
          : []),
      ]);
    }
    return;
  }
  if (live) {
    await settlePayment(db, ref, session, event.id, attempt);
    return;
  }
  // Unique constraints and changes() prevent a retry re-granting a manually revoked role.
  const now = Date.now();
  const target = 'stripe_trials';
  const field = 'reference';
  await db.batch([
    db
      .prepare(
        `INSERT INTO stripe_payments(mode,event_id,session_id,amount,currency,confirmed_at,trial)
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

// A signed event can arrive before the Checkout Session creation response.
function linkSession(db: Database, reader: string, id: string, session: string, url: string | null) {
  return [
    db
      .prepare(
        `UPDATE checkouts SET session=?,url=?,state=?
       WHERE reader_id=? AND id=? AND session IS NULL AND state='creating'
       AND EXISTS(SELECT 1 FROM readers WHERE id=? AND paid_at IS NULL)`,
      )
      .bind(session, url, url ? 'pending' : 'processing', reader, id, reader),
    conversionEvent(db, 'checkout_started', Date.now(), true),
  ];
}

export async function attachSession(
  db: Database,
  reader: string,
  id: string,
  session: string,
  url: string | null = null,
) {
  const [changed] = (await db.batch(linkSession(db, reader, id, session, url))) as { meta: { changes: number } }[];
  return changed.meta.changes === 1;
}

export async function settlePayment(
  db: Database,
  ref: string,
  session: { id: string; payment_intent?: string },
  eventId: string,
  attempt?: string,
) {
  const now = Date.now();
  const intent =
    typeof session.payment_intent === 'string' && /^pi_[a-zA-Z0-9]{1,200}$/.test(session.payment_intent)
      ? session.payment_intent
      : null;
  await db.batch([
    ...(attempt ? linkSession(db, ref, attempt, session.id, null) : []),
    db
      .prepare(
        `UPDATE stripe_payments SET session_id=?,intent=?,event_id=?,source='stripe'
     WHERE reader_id=? AND mode='live' AND source='manual' AND refunded=0 AND (session_id=? OR session_id LIKE 'manual_%')
     AND confirmed_at=(SELECT paid_at FROM readers WHERE id=?) AND NOT EXISTS (SELECT 1 FROM stripe_payments WHERE event_id=? OR (session_id=? AND source='stripe'))`,
      )
      .bind(session.id, intent, eventId, ref, session.id, ref, eventId, session.id),
    db
      .prepare(
        `INSERT INTO stripe_payments(mode,event_id,session_id,amount,currency,confirmed_at,reader_id,intent,duplicate,refunded)
     SELECT 'live',?,?,5000,'ron',?,id,?,(paid_at IS NOT NULL OR EXISTS (SELECT 1 FROM stripe_payments WHERE reader_id=? AND mode='live' AND amount>refunded)),
     0
     FROM readers WHERE id=? ON CONFLICT DO NOTHING`,
      )
      .bind(eventId, session.id, now, intent, ref, ref),
    conversionEvent(db, 'payment_confirmed', now, true),
    db
      .prepare(
        `UPDATE readers SET paid_at=? WHERE changes()=1 AND id=? AND paid_at IS NULL AND EXISTS (SELECT 1 FROM stripe_payments WHERE session_id=? AND duplicate=0 AND refunded<amount)`,
      )
      .bind(now, ref, session.id),
    db.prepare("UPDATE checkouts SET state='confirmed',url=NULL WHERE changes()=1 AND reader_id=?").bind(ref),
    ...(intent ? applyRefundBalance(db, intent) : []),
  ]);
  const paid = await db
    .prepare("SELECT reader_id,refunded FROM stripe_payments WHERE session_id=? AND mode='live'")
    .bind(session.id)
    .first<{ reader_id: string | null; refunded: number }>();
  if (!paid || (paid.reader_id && paid.reader_id !== ref)) throw new AppError(400, 'Verifică plata și contul.');
}
