import { requestCode } from '@/db/reader-codes';
import { checkPayment, checkout } from '@/db/checkout';
import { membership, grant, library, editLibrary } from '@/db/membership';
import { getPoemDb } from '@/db/binding';
import { readerPayments } from '@/db/stripe';
import { clientIp } from '@/db/client-ip';
import { accountAction, currentReader, sessionCookie } from '@/db/readers';
import { AppError, readJson, requireSameOrigin } from '@/lib/access';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };
function failure(error: unknown) {
  const status = error instanceof AppError ? error.status : 503;
  const reason = error instanceof AppError && /^[a-z]+$/.test(error.message) ? error.message : 'invalid';
  return Response.json(
    {
      error:
        error instanceof AppError && error.message === 'payment_unavailable'
          ? 'payment_unavailable'
          : status === 503
            ? 'offline'
            : reason,
    },
    { status, headers },
  );
}
export async function GET(request: Request) {
  try {
    const reader = await currentReader(getPoemDb(), request.headers.get('cookie'));
    const payments =
      reader && new URL(request.url).searchParams.has('payments')
        ? await readerPayments(getPoemDb(), reader.reference)
        : undefined;
    return Response.json(
      { reader, payments, member: payments && reader ? await membership(getPoemDb(), reader.reference) : undefined },
      { headers },
    );
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      throw new AppError(415, 'invalid');
    const body = await readJson(request, 4096);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'invalid');
    const db = getPoemDb();
    if (body.action === 'resetemail') {
      await requestCode(db, body.email, clientIp(request));
      return Response.json({ ok: true }, { headers });
    }
    if (['checkPayment', 'buy', 'cancel', 'promo', 'library', 'add', 'remove', 'read'].includes(body.action)) {
      const reader = await currentReader(db, request.headers.get('cookie'));
      if (!reader || reader.reference !== body.reference) throw new AppError(401, 'expired');
      const id = reader.reference;
      if (body.action === 'checkPayment') return Response.json(await checkPayment(db, id), { headers });
      if (body.action === 'buy' || body.action === 'cancel')
        return Response.json(await checkout(db, id, body.action), { headers });
      else if (body.action === 'promo' && typeof body.code === 'string' && body.code.trim())
        await grant(db, id, body.code);
      else {
        if (reader.role !== 'paid') throw new AppError(403, 'invalid');
        return Response.json(body.action === 'library' ? await library(db, id) : await editLibrary(db, body, id), {
          headers,
        });
      }
      return Response.json({ ok: true }, { headers });
    }
    const { reader, token, recovery } = await accountAction(
      getPoemDb(),
      body,
      request.headers.get('cookie'),
      clientIp(request),
    );
    return Response.json(
      { reader, recovery },
      { headers: token === undefined ? headers : { ...headers, 'Set-Cookie': sessionCookie(token) } },
    );
  } catch (error) {
    return failure(error);
  }
}
