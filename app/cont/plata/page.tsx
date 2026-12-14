import { getPoemDb } from '@/db/binding';
import { automaticPayments } from '@/db/stripe';
import { getShopSettings } from '@/db/shop';
import { requestLanguage } from '@/lib/request-language';
import AccountPage from '../account-page';
import { readerCopy } from '../copy';

export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const copy = readerCopy(await requestLanguage());
  return { title: copy.payment + ' · Poetio', robots: { index: false, follow: false } };
}
export default async function RegistrationPayment() {
  return (
    <AccountPage
      initialLanguage={await requestLanguage()}
      initialMode="payment"
      automatic={await automaticPayments(getPoemDb())}
      paymentUrl={(await getShopSettings(getPoemDb())).registration_url}
    />
  );
}
