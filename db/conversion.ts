import { randomUUID } from 'node:crypto';
import type { Database } from './poems';

export type ConversionEvent =
  'signup' | 'checkout_started' | 'checkout_abandoned' | 'payment_confirmed' | 'payment_refunded';

export function conversionEvent(db: Database, type: ConversionEvent, created = Date.now(), afterChange = false) {
  return db
    .prepare(
      afterChange
        ? 'INSERT INTO reader_conversion_events(id,type,created) SELECT ?,?,? WHERE changes()=1'
        : 'INSERT INTO reader_conversion_events(id,type,created) VALUES(?,?,?)',
    )
    .bind(randomUUID(), type, created);
}

export async function conversionStats(db: Database) {
  const since = Date.now() - 30 * 86400000;
  const rows = (
    await db
      .prepare('SELECT type,count(*) AS total,sum(created>=?) AS last30 FROM reader_conversion_events GROUP BY type')
      .bind(since)
      .all<{ type: ConversionEvent; total: number; last30: number }>()
  ).results;
  const result = Object.fromEntries(
    (['signup', 'checkout_started', 'checkout_abandoned', 'payment_confirmed', 'payment_refunded'] as const).map(
      type => {
        const row = rows.find(item => item.type === type);
        return [type, { total: row?.total || 0, last30: row?.last30 || 0 }];
      },
    ),
  );
  const interactions = (
    await db
      .prepare(
        `SELECT kind,COUNT(DISTINCT session_id) AS total,
         COUNT(DISTINCT CASE WHEN created_at>=? THEN session_id END) AS last30
         FROM reading_events WHERE kind IN ('comment_gate','signup_start','paid_start') GROUP BY kind`,
      )
      .bind(since)
      .all<{ kind: string; total: number; last30: number }>()
  ).results;
  for (const kind of ['comment_gate', 'signup_start', 'paid_start']) {
    const row = interactions.find(item => item.kind === kind);
    result[kind] = { total: row?.total || 0, last30: row?.last30 || 0 };
  }
  const payments = await db
    .prepare(
      `SELECT count(distinct case when duplicate=0 then reader_id end) accounts,
  count(distinct case when duplicate=0 and confirmed_at>=? then reader_id end) recent,
  count(case when duplicate=1 then 1 end) duplicates,
  count(case when duplicate=1 and confirmed_at>=? then 1 end) recentDuplicates
  FROM stripe_payments WHERE mode='live' AND source='stripe' AND amount>0`,
    )
    .bind(since, since)
    .first<{ accounts: number; recent: number; duplicates: number; recentDuplicates: number }>();
  result.paid_accounts = { total: payments!.accounts, last30: payments!.recent };
  result.duplicate_payments = { total: payments!.duplicates, last30: payments!.recentDuplicates };
  return result;
}
