import { verifyStripeAccess } from '@/db/checkout';
import { getPoemDb } from '@/db/binding';
import { stripeMode, stripeAdmin, changeStripe } from '@/db/stripe';
import { AppError, requireOwner, requireSafeMutation, readJson } from '@/lib/access';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store' };
function failure(error: unknown) {
  return Response.json(
    { error: error instanceof AppError ? error.message : 'Configurarea Stripe este indisponibilă.' },
    { headers, status: error instanceof AppError ? error.status : 503 },
  );
}
export async function GET(request: Request) {
  try {
    requireOwner(request);
    const params = new URL(request.url).searchParams;
    return Response.json(await stripeAdmin(getPoemDb(), stripeMode(params.get('mode')), Number(params.get('offset'))), {
      headers,
    });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: Request) {
  try {
    requireSafeMutation(request);
    const data = await readJson(request, 4096);
    if (data?.action === 'verify' && data.mode === 'live') await verifyStripeAccess(getPoemDb());
    else await changeStripe(getPoemDb(), data);
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    return failure(error);
  }
}
