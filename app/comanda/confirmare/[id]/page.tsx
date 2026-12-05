import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPoemDb } from '@/db/binding';
import { getOrderRequest } from '@/db/shop';
import { requestLanguage } from '@/lib/request-language';
import { pick } from '@/lib/site-language';
import ConfirmView from './confirm-view';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return {
    title: pick(
      language,
      'Confirmă comanda — Poetio',
      'Confirm your order — Poetio',
      'Confirmez votre commande — Poetio',
      'Bestellung bestätigen — Poetio',
      'Confirma tu pedido — Poetio',
      'Conferma l’ordine — Poetio',
    ),
    robots: { index: false, follow: false },
    // The link carries the confirmation code; keep it out of other sites' logs.
    referrer: 'no-referrer',
  };
}

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// Opened from the email sent at checkout (scripts/notify-comments.py). Opening it changes nothing:
// mail scanners open links too. The buyer confirms with the button, which places the order.
export default async function ConfirmPage({ params, searchParams }: Props) {
  const code = (await searchParams).cod;
  const request = await getOrderRequest(getPoemDb(), (await params).id, code);
  if (!request || typeof code !== 'string') notFound();
  return <ConfirmView initialLanguage={await requestLanguage()} request={request} code={code} />;
}
