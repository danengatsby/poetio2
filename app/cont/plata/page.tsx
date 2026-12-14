import { redirect } from 'next/navigation';

export default async function RegistrationPaymentRedirect({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string }>;
}) {
  const { lang } = await searchParams;
  redirect('/cont' + (lang ? '?lang=' + encodeURIComponent(lang) : ''));
}
