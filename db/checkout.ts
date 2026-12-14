import { randomUUID } from 'node:crypto';
import { AppError } from '../lib/access';
import type { Database } from './poems';
import { liveCheckout } from './stripe';
import { conversionEvent } from './conversion';

type Attempt = { id: string; state: string; session: string | null; url: string | null; created: number };
const conflict = () => new AppError(409, 'pending');
async function stripeApi(key: string, path: string, params?: URLSearchParams, nonce?: string) {
  const res = await fetch('https://api.stripe.com/v1/checkout/sessions' + path, {
    method: params ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + key, ...(nonce ? { 'Idempotency-Key': nonce } : {}) },
    body: params,
    signal: AbortSignal.timeout(12000),
    redirect: 'error',
  });
  if (!res.ok) throw new AppError(503, 'offline');
  return res.json();
}
export async function checkout(db: Database, reader: string, action: string) {
  const { key, url, ready } = await liveCheckout(db);
  const previous = await db.prepare('SELECT * FROM checkouts WHERE reader_id=?').bind(reader).first<Attempt>();
  if (action === 'cancel') {
    if (!previous || previous.state !== 'pending') throw conflict();
    if (previous.session) {
      if (!key) throw conflict();
      const path = '/' + encodeURIComponent(previous.session);
      let status = (await stripeApi(key, path)).status;
      if (status === 'open')
        status = (await stripeApi(key, path + '/expire', new URLSearchParams(), 'cancel_' + previous.id)).status;
      if (status !== 'expired') throw conflict();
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
    if (current.status !== 'expired') throw conflict();
    await db.batch([
      db.prepare("UPDATE checkouts SET state='cancelled',url=NULL WHERE id=? AND state='pending'").bind(previous.id),
      conversionEvent(db, 'checkout_abandoned', Date.now(), true),
    ]);
  }
  const retry = previous?.state === 'creating' && key && previous.created > now - 86400000;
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
  if (!/^cs_live_[A-Za-z0-9]+$/.test(session.id) || new URL(session.url).origin !== 'https://checkout.stripe.com')
    throw new AppError(503, 'offline');
  const saved = (await db.batch([
    db
      .prepare(
        "UPDATE checkouts SET session=?,url=?,state='pending' WHERE id=? AND state='creating' AND EXISTS(SELECT 1 FROM readers WHERE id=? AND paid_at IS NULL)",
      )
      .bind(session.id, session.url, id, reader),
    conversionEvent(db, 'checkout_started', Date.now(), true),
  ])) as { meta: { changes: number } }[];
  if (!saved[0].meta.changes) throw conflict();
  return { url: session.url };
}

export async function refund(db: Database, intent: string, amount: number) {
  await db.batch([
    db
      .prepare(
        "INSERT INTO reader_conversion_events(id,type,created) SELECT ?,'payment_refunded',? WHERE EXISTS(SELECT 1 FROM stripe_payments WHERE intent=? AND refunded=0 AND duplicate=0 AND mode='live')",
      )
      .bind(randomUUID(), Date.now(), intent),
    db
      .prepare(
        'INSERT INTO reader_refunds(intent,amount) VALUES(?,?) ON CONFLICT(intent) DO UPDATE SET amount=max(amount,excluded.amount)',
      )
      .bind(intent, amount),
    db
      .prepare("UPDATE stripe_payments SET refunded=max(refunded,?) WHERE intent=? AND mode='live' AND amount>=?")
      .bind(amount, intent, amount),
    db
      .prepare(
        `UPDATE readers SET paid_at=NULL WHERE EXISTS(SELECT 1 FROM stripe_payments p WHERE p.intent=? AND p.reader_id=readers.id AND p.mode='live' AND p.refunded=p.amount AND p.duplicate=0 AND p.confirmed_at=readers.paid_at)`,
      )
      .bind(intent),
    db
      .prepare(
        `UPDATE checkouts SET state='refunded',url=NULL WHERE state='confirmed' AND reader_id IN(SELECT reader_id FROM stripe_payments WHERE intent=? AND refunded=amount AND duplicate=0 AND mode='live')`,
      )
      .bind(intent),
  ]);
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
  const idempotency = 'poetio-refund-' + seq;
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
  const result = (await response.json()) as { id?: string; payment_intent?: string; amount?: number; status?: string };
  if (
    !response.ok ||
    result.payment_intent !== intent ||
    result.amount !== row.amount - row.refunded ||
    !/^re_[a-zA-Z0-9]+$/.test(result.id || '')
  )
    throw new AppError(503, 'Stripe nu a confirmat rambursarea. Verifică istoricul înainte de a repeta.');
  await db.prepare('UPDATE stripe_payments SET intent=? WHERE seq=? AND intent IS NULL').bind(intent, seq).run();
  await refund(db, intent, row.refunded + (result.amount || 0));
}
