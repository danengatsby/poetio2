import { randomUUID } from 'node:crypto';
import { createRateLimit } from '../lib/rate-limit';
import { AppError } from '../lib/access';
import type { Database } from './poems';
import { attachSession, liveCheckout, settlePayment } from './stripe';
import { fetchRefunds, recordRefunds, validRefund } from './refunds';
import { conversionEvent } from './conversion';

type Attempt = { id: string; state: string; session: string | null; url: string | null; created: number };
const conflict = () => new AppError(409, 'pending');
async function stripeApi(
  key: string,
  path: string,
  params?: URLSearchParams,
  nonce?: string,
  signal = AbortSignal.timeout(12000),
) {
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions' + path, {
    method: params ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key, ...(nonce ? { 'Idempotency-Key': nonce } : {}) },
    body: params,
    signal,
    redirect: 'error',
  });
  if (!res.ok) throw new AppError(503, 'offline');
  return res.json();
}

export async function verifyStripeAccess(db: Database) {
  const { verificationKey, ready } = await liveCheckout(db);
  if (!ready || !verificationKey) throw new AppError(409, 'Lipsește configurația pentru verificare.');
  try {
    const page = await stripeApi(verificationKey, '?limit=1');
    if (page?.object !== 'list' || !Array.isArray(page.data)) throw offline();
  } catch {
    throw new AppError(503, 'Stripe nu a confirmat accesul de citire. Verifică cheia, permisiunile și conexiunea.');
  }
}

export const retryWindow = 24 * 3600000;
const offline = () => new AppError(503, 'offline');
function checkoutUrl(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value) || new URL(value).origin !== 'https://checkout.stripe.com')
    throw offline();
  return value;
}

// A lost POST response is ambiguous after Stripe's idempotency window.
// Check every page covering the original attempt and its possible retries.
async function findSession(key: string, reader: string, attempt: Attempt) {
  const query = new URLSearchParams({
    'created[gte]': String(Math.floor(attempt.created / 1000) - 300),
    'created[lte]': String(Math.ceil((attempt.created + retryWindow) / 1000) + 300),
    limit: '100',
  });
  let match;
  const signal = AbortSignal.timeout(20000);
  for (;;) {
    const page = await stripeApi(key, '?' + query, undefined, undefined, signal);
    if (page?.object !== 'list' || !Array.isArray(page.data) || typeof page.has_more !== 'boolean') throw offline();
    for (const session of page.data) {
      if (
        session?.object !== 'checkout.session' ||
        typeof session.id !== 'string' ||
        !/^cs_live_[a-zA-Z0-9]+$/.test(session.id)
      )
        throw offline();
      if (session.metadata?.poetio_checkout !== attempt.id) {
        // A session for this reader with missing metadata is ambiguous.
        if (
          session.client_reference_id === reader &&
          !session.metadata?.poetio_checkout &&
          session.status !== 'expired'
        )
          throw offline();
        continue;
      }
      if (
        match ||
        session.client_reference_id !== reader ||
        session.livemode !== true ||
        session.mode !== 'payment' ||
        session.payment_link ||
        session.amount_total !== 5000 ||
        session.currency !== 'ron'
      )
        throw offline();
      match = session;
    }
    if (!page.has_more) return match;
    const cursor = page.data.at(-1)?.id;
    if (!cursor || query.get('starting_after') === cursor) throw offline();
    query.set('starting_after', cursor);
  }
}

async function recoverCreation(db: Database, key: string, reader: string, attempt: Attempt, cancel: boolean) {
  const session = await findSession(key, reader, attempt);
  if (session?.status === 'complete') {
    if (!['paid', 'unpaid'].includes(session.payment_status)) throw offline();
    if (
      session.payment_status === 'paid' &&
      (typeof session.payment_intent !== 'string' || !/^pi_[a-zA-Z0-9]{1,200}$/.test(session.payment_intent))
    )
      throw offline();
    if (session.payment_status === 'paid') {
      await settlePayment(db, reader, session, 'recovery_' + attempt.id, attempt.id);
      return { confirmed: true };
    }
    await attachSession(db, reader, attempt.id, session.id);
    throw conflict();
  }
  if (session) {
    if (session.payment_status !== 'unpaid') throw offline();
    if (session.status === 'open') {
      if (!cancel) {
        const url = checkoutUrl(session.url);
        if (!(await attachSession(db, reader, attempt.id, session.id, url))) throw conflict();
        return { url };
      }
      const expired = await stripeApi(key, '/' + session.id + '/expire', new URLSearchParams(), 'cancel_' + attempt.id);
      if (expired.status !== 'expired') throw conflict();
    } else if (session.status !== 'expired') throw offline();
  }
  // Another request or webhook may have resolved the same attempt while we waited.
  const closed = await db
    .prepare(
      `UPDATE checkouts SET state='cancelled',url=NULL
    WHERE reader_id=? AND id=? AND state='creating' AND session IS NULL`,
    )
    .bind(reader, attempt.id)
    .run();
  if (!closed.meta.changes) throw conflict();
  return null;
}

// A Payment Link does not give the app a session ID until its first event.
// Only accept a single completed session for this link, reader and attempt window.
async function findLinkSession(key: string, link: string, reader: string, attempt: Attempt) {
  const since = Math.floor(attempt.created / 1000);
  const query = new URLSearchParams({
    payment_link: link,
    status: 'complete',
    'created[gte]': String(since),
    limit: '100',
  });
  const signal = AbortSignal.timeout(12000);
  let match;
  for (let i = 0; i < 10; i++) {
    const page = await stripeApi(key, '?' + query, undefined, undefined, signal);
    if (page?.object !== 'list' || !Array.isArray(page.data) || typeof page.has_more !== 'boolean') throw offline();
    for (const session of page.data) {
      if (session?.client_reference_id !== reader) continue;
      if (
        match ||
        !Number.isSafeInteger(session.created) ||
        session.created < since ||
        session.payment_link !== link ||
        session.status !== 'complete'
      )
        throw offline();
      match = session;
    }
    if (!page.has_more) return match;
    const cursor = page.data.at(-1)?.id;
    if (
      typeof cursor !== 'string' ||
      !/^cs_live_[a-zA-Z0-9]{1,200}$/.test(cursor) ||
      cursor === query.get('starting_after')
    )
      throw offline();
    query.set('starting_after', cursor);
  }
  throw offline();
}

type StripeSession = {
  object: string;
  id: string;
  client_reference_id: string;
  livemode: boolean;
  mode: string;
  currency: string;
  amount_total: number;
  payment_link?: string | null;
  metadata?: { poetio_checkout?: string };
  status: string;
  payment_status: string;
  payment_intent?: string;
};

// No client-supplied return value, amount or session ID is proof of payment.
async function reconcileSession(db: Database, reader: string, attempt: Attempt, session: StripeSession, link?: string) {
  const direct = !session?.payment_link;
  if (
    session?.object !== 'checkout.session' ||
    typeof session.id !== 'string' ||
    !/^cs_live_[a-zA-Z0-9]{1,200}$/.test(session.id) ||
    (attempt.session !== null && session.id !== attempt.session) ||
    session.client_reference_id !== reader ||
    session.livemode !== true ||
    session.mode !== 'payment' ||
    session.currency !== 'ron' ||
    session.amount_total !== 5000 ||
    (direct ? session.metadata?.poetio_checkout !== attempt.id : session.payment_link !== link || !!attempt.url)
  )
    throw offline();
  const paid = session.status === 'complete' && session.payment_status === 'paid';
  if (
    paid
      ? typeof session.payment_intent !== 'string' || !/^pi_[a-zA-Z0-9]{1,200}$/.test(session.payment_intent)
      : session.payment_status !== 'unpaid' || !['open', 'complete', 'expired'].includes(session.status)
  )
    throw offline();

  // The webhook, cancellation or another tab may have won while Stripe was responding.
  const current = await db
    .prepare(
      `SELECT 1 FROM checkouts c JOIN readers r ON r.id=c.reader_id
    WHERE reader_id=? AND c.id=? AND c.session IS ? AND c.state=? AND r.paid_at IS NULL`,
    )
    .bind(reader, attempt.id, attempt.session, attempt.state)
    .first();
  if (!current) return false;
  if (paid) {
    await settlePayment(db, reader, session, 'recovery_' + attempt.id, direct ? attempt.id : undefined);
    return !!(await db.prepare('SELECT 1 FROM readers WHERE id=? AND paid_at IS NOT NULL').bind(reader).first());
  } else if (session.status === 'complete' && attempt.state === 'pending') {
    await db
      .prepare(
        "UPDATE checkouts SET state='processing',session=?,url=NULL WHERE reader_id=? AND id=? AND state='pending'",
      )
      .bind(session.id, reader, attempt.id)
      .run();
  } else if (session.status === 'expired' && attempt.state === 'pending' && direct) {
    await db.batch([
      db
        .prepare("UPDATE checkouts SET state='cancelled',url=NULL WHERE reader_id=? AND id=? AND state='pending'")
        .bind(reader, attempt.id),
      conversionEvent(db, 'checkout_abandoned', Date.now(), true),
    ]);
  }
  return false;
}

const checks = createRateLimit(1, 10000);
const inFlight = new Map<string, Promise<void>>();

export async function checkPayment(db: Database, reader: string) {
  const attempt = await db
    .prepare(
      `SELECT c.* FROM checkouts c JOIN readers r ON r.id=c.reader_id
    WHERE c.reader_id=? AND r.paid_at IS NULL AND c.state IN ('pending','processing')`,
    )
    .bind(reader)
    .first<Attempt>();
  if (!attempt) return { checked: false };
  const { verificationKey, linkId, ready } = await liveCheckout(db);
  if (!ready || !verificationKey || !linkId) return { checked: false };
  const pending = inFlight.get(attempt.id);
  if (pending) {
    await pending;
    return { checked: true };
  }
  if (!checks.allows(reader)) return { checked: false, throttled: true };
  checks.record(reader);
  const check = async () => {
    const session = attempt.session
      ? await stripeApi(verificationKey, '/' + encodeURIComponent(attempt.session))
      : await findLinkSession(verificationKey, linkId, reader, attempt);
    if (!session && !attempt.session) return;
    await reconcileSession(db, reader, attempt, session, linkId);
  };
  const work = check();
  inFlight.set(attempt.id, work);
  try {
    await work;
    return { checked: true };
  } finally {
    inFlight.delete(attempt.id);
  }
}

export async function checkout(db: Database, reader: string, action: string) {
  const { key, url, ready, linkId, verificationKey } = await liveCheckout(db);
  const previous = await db.prepare('SELECT * FROM checkouts WHERE reader_id=?').bind(reader).first<Attempt>();
  const stale = previous?.state === 'creating' && previous.created <= Date.now() - retryWindow;
  if (previous?.state === 'creating' && (!key || !ready || previous.session))
    throw new AppError(503, 'payment_unavailable');
  if (stale && key) {
    const recovery = await recoverCreation(db, key, reader, previous, action === 'cancel');
    if (recovery) return recovery;
    if (action === 'cancel') return {};
  }
  if (action === 'cancel') {
    if (!previous || previous.state !== 'pending') throw conflict();
    if (previous.session) {
      if (!key) throw conflict();
      const path = '/' + encodeURIComponent(previous.session);
      const session = await stripeApi(key, path);
      if (session?.status === 'complete') {
        if (await reconcileSession(db, reader, previous, session, linkId)) return { confirmed: true };
        throw conflict();
      }
      let status = session.status;
      if (status === 'open')
        status = (await stripeApi(key, path + '/expire', new URLSearchParams(), 'cancel_' + previous.id)).status;
      if (status !== 'expired') throw conflict();
    } else {
      // A local cancellation is not evidence that Stripe rejected the payment.
      if (!ready || !verificationKey || !linkId) throw conflict();
      const session = await findLinkSession(verificationKey, linkId, reader, previous);
      if (session) {
        if (await reconcileSession(db, reader, previous, session, linkId)) return { confirmed: true };
        throw conflict();
      }
    }
    const cancelled = (await db.batch([
      db
        .prepare("UPDATE checkouts SET state='cancelled',url=NULL WHERE reader_id=? AND id=? AND state='pending'")
        .bind(reader, previous.id),
      conversionEvent(db, 'checkout_abandoned', Date.now(), true),
    ])) as { meta: { changes: number } }[];
    if (!cancelled[0].meta.changes) throw conflict();
    return {};
  }
  if (!ready || !url) throw new AppError(503, 'payment_unavailable');
  const now = Date.now();
  const row = await db
    .prepare('SELECT paid_at FROM readers WHERE id=?')
    .bind(reader)
    .first<{ paid_at: number | null }>();
  if (!row || row.paid_at !== null) throw conflict();
  if (previous?.state === 'pending' && previous.session && previous.url && key) {
    const current = await stripeApi(key, '/' + encodeURIComponent(previous.session));
    if (current.status === 'open') return { url: previous.url };
    if (current.status === 'complete') {
      if (await reconcileSession(db, reader, previous, current, linkId)) return { confirmed: true };
      throw conflict();
    }
    if (current.status !== 'expired') throw conflict();
    await db.batch([
      db.prepare("UPDATE checkouts SET state='cancelled',url=NULL WHERE id=? AND state='pending'").bind(previous.id),
      conversionEvent(db, 'checkout_abandoned', Date.now(), true),
    ]);
  }
  const retry = previous?.state === 'creating' && !stale;
  const id = retry ? previous.id : randomUUID();
  if (!retry) {
    const created = await db
      .prepare(
        `INSERT INTO checkouts(reader_id,id,state,created)
 SELECT id,?,?,? FROM readers WHERE id=? AND paid_at IS NULL
 AND NOT EXISTS(SELECT 1 FROM stripe_payments WHERE reader_id=? AND mode='live' AND amount>refunded AND amount>0)
 ON CONFLICT(reader_id) DO UPDATE SET id=excluded.id,state=excluded.state,created=excluded.created,session=NULL,url=NULL
 WHERE checkouts.state IN ('cancelled','failed','refunded')`,
      )
      .bind(id, key ? 'creating' : 'pending', now, reader, reader)
      .run();
    if (!created.meta.changes) throw conflict();
  }
  if (!key) {
    await conversionEvent(db, 'checkout_started').run();
    return { url: url + '?client_reference_id=' + reader };
  }
  const params = new URLSearchParams({
    mode: 'payment',
    client_reference_id: reader,
    'line_items[0][price_data][currency]': 'ron',
    'line_items[0][price_data][unit_amount]': '5000',
    'line_items[0][price_data][product_data][name]': 'Poetio · Paid',
    'line_items[0][quantity]': '1',
    'metadata[poetio_checkout]': id,
    success_url: 'https://poetio.cloud/cont?result=success',
    cancel_url: 'https://poetio.cloud/cont?result=cancel',
  });
  const session = await stripeApi(key, '', params, id);
  if (typeof session?.id !== 'string' || !/^cs_live_[A-Za-z0-9]+$/.test(session.id) || session.status !== 'open')
    throw offline();
  const destination = checkoutUrl(session.url);
  if (!(await attachSession(db, reader, id, session.id, destination))) throw conflict();
  return { url: destination };
}

export async function manualRefund(db: Database, seq: number, suppliedIntent = '') {
  const { key } = await liveCheckout(db);
  if (!key) throw new AppError(503, 'Configurează cheia restricționată LIVE pentru a procesa rambursări.');
  const row = await db
    .prepare(
      "SELECT intent,amount,refunded,session_id FROM stripe_payments WHERE seq=? AND mode='live' AND amount=5000 AND refunded<amount AND duplicate=0",
    )
    .bind(seq)
    .first<{ intent: string | null; amount: number; refunded: number; session_id: string }>();
  if (!row) throw conflict();
  const intent = row.intent || suppliedIntent;
  if (!/^pi_[a-zA-Z0-9]{1,200}$/.test(intent)) throw new AppError(400, 'Introdu PaymentIntent din Stripe (pi_…).');
  const history = await db
    .prepare(
      `SELECT count(*) FILTER(WHERE status IN ('failed','canceled')) AS failures,
    count(*) FILTER(WHERE status IN ('pending','requires_action')) AS waiting
    FROM stripe_refunds WHERE intent=?`,
    )
    .bind(intent)
    .first<{ failures: number; waiting: number }>();
  if (history?.waiting) throw new AppError(409, 'Există deja o rambursare în curs.');
  // A failed attempt needs a new key. Network retries reuse the existing one.
  const idempotency = 'poetio-refund-' + seq + (history?.failures ? '-retry-' + history.failures : '');
  const legacy = await db
    .prepare('SELECT 1 FROM reader_refunds WHERE intent=? AND legacy_amount>0')
    .bind(intent)
    .first();
  if (legacy) {
    const prior = await fetchRefunds(key, intent);
    if (
      !prior.length ||
      prior.some(r => r.status === 'pending' || r.status === 'requires_action') ||
      prior.reduce((sum, r) => sum + (r.status === 'succeeded' ? r.amount : 0), 0) !== row.refunded
    )
      throw conflict();
    await recordRefunds(db, intent, prior);
  }
  const params = new URLSearchParams({
    payment_intent: intent,
    amount: String(row.amount - row.refunded),
    reason: 'requested_by_customer',
  });
  const response = await fetch('https://api.stripe.com/v1/refunds', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'Idempotency-Key': idempotency },
    body: params,
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  const result = await response.json();
  if (
    !response.ok ||
    (result?.currency !== undefined && result.currency !== 'ron') ||
    !validRefund(result) ||
    result.payment_intent !== intent ||
    result.amount !== row.amount - row.refunded
  )
    throw new AppError(503, 'Stripe nu a confirmat rambursarea. Verifică istoricul înainte de a repeta.');
  await db.prepare('UPDATE stripe_payments SET intent=? WHERE seq=? AND intent IS NULL').bind(intent, seq).run();
  await recordRefunds(db, intent, [result]);
  const current = await db
    .prepare('SELECT status FROM stripe_refunds WHERE id=? AND intent=?')
    .bind(result.id, intent)
    .first<{ status: string }>();
  if (!current || ['failed', 'canceled'].includes(current.status))
    throw new AppError(409, 'Rambursarea a eșuat sau a fost anulată. Verifică plata în Stripe.');
  return current.status;
}
