import { getPoemDb } from '@/db/binding';
import { clientIp } from '@/db/client-ip';
import { checkoutReceipt, confirmOrderRequest, requestOrder, resendConfirmation, changeCheckout } from '@/db/shop';
import { AppError, apiError, readJson, requireSameOrigin } from '@/lib/access';
import { createRateLimit } from '@/lib/rate-limit';
import { ORDER_LIMITS } from '@/lib/shop';

export const dynamic = 'force-dynamic';

const perAddress = createRateLimit(ORDER_LIMITS.perAddressPerHour, 3_600_000);
const headers = { 'Cache-Control': 'no-store' };

// Orders for books sold on Poetio, in two steps. The checkout sends a request: it holds nothing
// and the buyer gets an email to confirm it (db/shop.ts requestOrder). The link in that email
// leads to a page that confirms it here, which places the order. nginx limits how often one
// visitor may call this; one IP address may send a few requests an hour, and db/shop.ts limits the rest.
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      throw new AppError(415, 'Formatul cererii nu este acceptat.');
    const ip = clientIp(request);
    const data = await readJson(request, 16_384);
    const db = getPoemDb();
    if (data?.action === 'receipt')
      return Response.json(await checkoutReceipt(db, data.attempt_key, data.signature), { headers });
    if (data?.action === 'change')
      return Response.json(await changeCheckout(db, data.attempt_key, data.signature), { headers });
    if (data?.action === 'resend')
      return Response.json(await resendConfirmation(db, data.attempt_key, data.signature), { headers });
    if (data?.action === 'confirm') {
      const order = await confirmOrderRequest(db, data.request_id, data.code);
      return Response.json({ order }, { status: order.replayed ? 200 : 201, headers });
    }
    const result = await requestOrder(db, data, () => {
      if (!perAddress.allows(ip))
        throw new AppError(
          429,
          'De la această conexiune s-au trimis deja mai multe comenzi. Încearcă din nou peste o oră.',
        );
    });
    if ('request' in result && !result.request.replayed) perAddress.record(ip);
    return Response.json(result, { status: 'request' in result && !result.request.replayed ? 202 : 200, headers });
  } catch (error) {
    return apiError(error);
  }
}
