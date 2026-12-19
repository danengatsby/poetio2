import { randomUUID } from 'node:crypto';
import { AppError } from '../lib/access';
import type { Database } from './poems';

const statuses = ['pending', 'requires_action', 'succeeded', 'failed', 'canceled'];
type Refund = { id: string; payment_intent: string; amount: number; status: string };
export function validRefund(value: unknown): value is Refund {
  const r = value as Refund;
  return (
    !!r &&
    typeof r.id === 'string' &&
    /^(re|pyr)_[a-zA-Z0-9]{1,200}$/.test(r.id) &&
    typeof r.payment_intent === 'string' &&
    /^pi_[a-zA-Z0-9]{1,200}$/.test(r.payment_intent) &&
    Number.isSafeInteger(r.amount) &&
    r.amount > 0 &&
    r.amount <= 5000 &&
    statuses.includes(r.status)
  );
}

// Only undo a revocation made by this refund. A later purchase, grant or manual
// downgrade must not be overwritten when an older event is delivered again.
export function applyRefundBalance(db: Database, intent: string) {
  const payment = "intent=? AND mode='live' AND amount=5000 AND duplicate=0";
  return [
    db
      .prepare(
        `INSERT INTO reader_conversion_events(id,type,created)
      SELECT ?,'payment_refunded',? WHERE EXISTS (
        SELECT 1 FROM stripe_payments WHERE ${payment} AND refunded=0
        AND (SELECT amount FROM reader_refunds WHERE intent=?)>0)`,
      )
      .bind(randomUUID(), Date.now(), intent, intent),
    db
      .prepare(
        `UPDATE stripe_payments SET refunded=(SELECT amount FROM reader_refunds WHERE intent=?)
      WHERE intent=? AND mode='live' AND amount=5000 AND EXISTS(SELECT 1 FROM reader_refunds WHERE intent=?)`,
      )
      .bind(intent, intent, intent),
    db
      .prepare(
        `UPDATE readers SET paid_at=NULL WHERE EXISTS (
      SELECT 1 FROM stripe_payments WHERE ${payment} AND reader_id=readers.id
      AND refunded=amount AND confirmed_at=readers.paid_at)`,
      )
      .bind(intent),
    db
      .prepare(
        `UPDATE reader_refunds SET revoked_at=(SELECT confirmed_at FROM stripe_payments WHERE ${payment})
      WHERE intent=? AND changes()=1`,
      )
      .bind(intent, intent),
    db
      .prepare(
        `UPDATE checkouts SET state='refunded',url=NULL WHERE changes()=1 AND state='confirmed'
      AND reader_id IN (SELECT reader_id FROM stripe_payments WHERE ${payment})`,
      )
      .bind(intent),
    db
      .prepare(
        `UPDATE readers SET paid_at=(SELECT revoked_at FROM reader_refunds WHERE intent=?)
      WHERE paid_at IS NULL AND EXISTS (SELECT 1 FROM stripe_payments p WHERE ${payment}
        AND p.reader_id=readers.id AND p.refunded<p.amount AND p.confirmed_at=(SELECT revoked_at FROM reader_refunds WHERE intent=?)
        AND NOT EXISTS (SELECT 1 FROM stripe_payments newer WHERE newer.reader_id=p.reader_id
          AND newer.mode='live' AND newer.duplicate=0 AND newer.seq>p.seq))`,
      )
      .bind(intent, intent, intent),
    db
      .prepare(
        `UPDATE checkouts SET state='confirmed' WHERE changes()=1 AND state='refunded'
      AND reader_id IN (SELECT reader_id FROM stripe_payments WHERE ${payment})`,
      )
      .bind(intent),
    db
      .prepare('UPDATE reader_refunds SET revoked_at=NULL WHERE intent=? AND amount<5000 AND revoked_at IS NOT NULL')
      .bind(intent),
  ];
}

// Merge snapshots by refund ID, never by event ID. A failure can arrive after
// success. An older success or pending snapshot cannot reverse a failure.
export async function recordRefunds(db: Database, intent: string, items: Refund[]) {
  if (!items.length || items.some(r => !validRefund(r) || r.payment_intent !== intent))
    throw new AppError(400, 'Rambursare Stripe invalidă.');
  await db.batch([
    ...items.map(r =>
      db
        .prepare(
          `INSERT INTO stripe_refunds(id,intent,amount,status) VALUES(?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status
      WHERE intent=excluded.intent AND amount=excluded.amount AND
      (status IN ('pending','requires_action') OR (status='succeeded' AND excluded.status IN ('failed','canceled')))`,
        )
        .bind(r.id, intent, r.amount, r.status),
    ),
    // Historic totals have no Stripe refund IDs. Do not double count replays.
    db
      .prepare(
        `INSERT INTO reader_refunds(intent,amount)
      SELECT ?,coalesce(sum(amount),0) FROM stripe_refunds WHERE intent=? AND status='succeeded'
      ON CONFLICT(intent) DO UPDATE SET amount=max(legacy_amount,excluded.amount)`,
      )
      .bind(intent, intent),
    ...applyRefundBalance(db, intent),
  ]);
}

// A charge total can include a refund which has not settled yet.
export async function fetchRefunds(key: string, intent: string) {
  const query = new URLSearchParams({ payment_intent: intent, limit: '100' });
  const items: Refund[] = [];
  const signal = AbortSignal.timeout(12000);
  for (;;) {
    const response = await fetch('https://api.stripe.com/v1/refunds?' + query, {
      headers: { Authorization: 'Bearer ' + key },
      redirect: 'error',
      signal,
    });
    if (!response.ok) throw new AppError(503, 'Verificarea rambursărilor a eșuat.');
    const page = await response.json();
    if (
      !Array.isArray(page.data) ||
      typeof page.has_more !== 'boolean' ||
      !page.data.every(
        (r: Record<string, unknown>) =>
          r?.currency === 'ron' && r.object === 'refund' && validRefund(r) && r.payment_intent === intent,
      )
    )
      throw new AppError(503, 'Răspuns Stripe invalid.');
    items.push(...page.data);
    if (!page.has_more) return items;
    if (!page.data.length || items.length >= 5000) throw new AppError(503, 'Lista rambursărilor este incompletă.');
    query.set('starting_after', items.at(-1)!.id);
  }
}
