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
  return Response.json({ error: status === 503 ? 'offline' : reason }, { status, headers });
}
export async function GET(request: Request) {
  try {
    const reader = await currentReader(getPoemDb(), request.headers.get('cookie'));
    const payments =
      reader && new URL(request.url).searchParams.has('payments')
        ? await readerPayments(getPoemDb(), reader.reference)
        : undefined;
    return Response.json({ reader, payments }, { headers });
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
