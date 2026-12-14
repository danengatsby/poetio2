import { getPoemDb } from '@/db/binding';
import { automaticPayments } from '@/db/stripe';
import { getShopSettings } from '@/db/shop';
import { requestLanguage } from '@/lib/request-language';
import AccountPage from './account-page';
import { readerCopy } from './copy';

export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const copy = readerCopy(await requestLanguage());
  return { title: copy.title + ' · Poetio', robots: { index: false, follow: false } };
}
export default async function Account({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const { mode } = await searchParams;
  return (
    <AccountPage
      automatic={await automaticPayments(getPoemDb())}
      paymentUrl={(await getShopSettings(getPoemDb())).registration_url}
      initialLanguage={await requestLanguage()}
      initialMode={mode === 'register' || mode === 'recover' ? mode : 'login'}
    />
  );
}
