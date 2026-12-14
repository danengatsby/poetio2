import { getPoemDb } from '@/db/binding';
import { stripeMode, stripeWebhook } from '@/db/stripe';
import { AppError } from '@/lib/access';
export const dynamic = 'force-dynamic';
export async function POST(request: Request, { params }: { params: Promise<{ mode: string }> }) {
  try {
    await stripeWebhook(getPoemDb(), request, stripeMode((await params).mode));
    return Response.json({ received: true });
  } catch (error) {
    return Response.json(
      { error: error instanceof AppError ? error.message : 'Serviciu indisponibil.' },
      { status: error instanceof AppError ? error.status : 503 },
    );
  }
}
