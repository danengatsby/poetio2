/* eslint-disable @next/next/no-html-link-for-pages -- Private administration uses document navigation. */
import type { Metadata } from 'next';
import { getAdminEmail } from '../../admin-auth';
import { isOwnerEmail } from '@/lib/access';
import VisitsAdmin from './visits-admin';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Vizite — Poetio', robots: { index: false, follow: false } };

export default async function Page() {
  const email = await getAdminEmail();
  if (!isOwnerEmail(email)) {
    return (
      <main className="unavailable shell" lang="ro">
        <h1>Vizite</h1>
        <p>Doar proprietarul site-ului poate vedea statistica vizitelor.</p>
        {!email && (
          <a className="primary-button" href="/admin/vizite">
            Autentificare în administrare
          </a>
        )}
        <a href="/">Vezi colecția</a>
      </main>
    );
  }
  return <VisitsAdmin />;
}
