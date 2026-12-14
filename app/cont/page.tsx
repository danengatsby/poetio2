import { getPoemDb } from '@/db/binding';
import { liveCheckout } from '@/db/stripe';
import { requestLanguage } from '@/lib/request-language';
import AccountPage from './account-page';
import { readerCopy } from './copy';

export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const copy = readerCopy(await requestLanguage());
  return { title: copy.title + ' · Poetio', robots: { index: false, follow: false } };
}
export default async function Account({ searchParams }: { searchParams: Promise<{ mode?: string; result?: string }> }) {
  const { mode, result } = await searchParams;
  const payment = await liveCheckout(getPoemDb());
  return (
    <AccountPage
      paymentAvailable={payment.ready}
      paymentResult={result === 'success' || result === 'cancel' ? result : undefined}
      initialLanguage={await requestLanguage()}
      initialMode={mode === 'register' || mode === 'recover' ? mode : 'login'}
    />
  );
}
