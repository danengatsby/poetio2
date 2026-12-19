import { getPoemDb } from '@/db/binding';
import { AppError, apiError, requireOwner, requireSafeMutation, readJson } from '@/lib/access';
import { grant, library, editLibrary, newGift } from '@/db/membership';
import { manualRefund } from '@/db/checkout';
import { createComment } from '@/db/comments';
import { createVideoComment } from '@/db/video-comments';
import { createBookComment } from '@/db/book-comments';
import { createAboutComment } from '@/db/about-comments';
import { conversionStats } from '@/db/conversion';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: Request) {
  try {
    requireOwner(request);
    const db = getPoemDb();
    const stats = await db
      .prepare(
        `SELECT count(*) AS readers,count(paid_at) AS paid,
 count(DISTINCT CASE WHEN EXISTS (SELECT 1 FROM stripe_payments p WHERE p.mode='live' AND p.reader_id=r.id AND p.amount>p.refunded AND p.duplicate=0) THEN id END) AS customers
 FROM readers r`,
      )
      .first<{ readers: number; paid: number; customers: number }>();
    const sums = await db
      .prepare(
        "SELECT coalesce(sum(CASE WHEN duplicate=0 THEN amount ELSE 0 END),0) AS gross,coalesce(sum(CASE WHEN duplicate=0 THEN refunded ELSE 0 END),0) AS refunds,coalesce(sum(duplicate AND amount>refunded),0) AS alerts FROM stripe_payments WHERE mode='live'",
      )
      .first<{ gross: number; refunds: number; alerts: number }>();
    const pending = (
      await db
        .prepare(
          "SELECT r.username AS email,c.state,c.created FROM checkouts c JOIN readers r ON c.reader_id=r.id WHERE c.state IN ('creating','pending','processing') ORDER BY c.created",
        )
        .all()
    ).results;
    return Response.json(
      { stats, sums, pending, funnel: await conversionStats(db), ...(await library(db)) },
      { headers },
    );
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(request: Request) {
  try {
    requireSafeMutation(request);
    const db = getPoemDb(),
      data = await readJson(request, 4500000);
    if (!data || typeof data.action !== 'string') throw new AppError(400, 'Cerere invalidă.');
    if (data.action === 'gift') return Response.json({ code: await newGift(db) }, { headers });
    if (data.action === 'grant' && typeof data.id === 'string') await grant(db, data.id);
    else if (data.action === 'refund' && Number.isSafeInteger(data.seq))
      return Response.json(
        { ok: true, status: await manualRefund(db, data.seq, typeof data.intent === 'string' ? data.intent : '') },
        { headers },
      );
    else if (data.action === 'comment' && typeof data.endpoint === 'string') {
      const match = data.endpoint.match(/^\/api\/(poems|books|videos)\/([^/]+)\/comments$/);
      if (data.endpoint === '/api/about/comments') await createAboutComment(db, data.comment);
      else if (match)
        await (match[1] === 'poems' ? createComment : match[1] === 'videos' ? createVideoComment : createBookComment)(
          db,
          match[2],
          data.comment,
        );
      else throw new AppError(400, 'Adresă invalidă.');
    } else return Response.json(await editLibrary(db, data), { headers });
    return Response.json({ ok: true }, { headers });
  } catch (e) {
    return apiError(e);
  }
}
