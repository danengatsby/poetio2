/* eslint-disable @next/next/no-html-link-for-pages -- Private administration uses document navigation. */
import type { Metadata } from 'next';
import { getAdminEmail } from '../../admin-auth';
import { isOwnerEmail } from '@/lib/access';
import OperationsPanel from './operations-panel';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Funcționare — Poetio', robots: { index: false, follow: false } };
export default async function OperationsPage() {
  const email = await getAdminEmail();
  if (!isOwnerEmail(email)) {
    return (
      <main className="unavailable shell" lang="ro">
        <h1>Funcționare</h1>
        <p>Panoul este disponibil numai proprietarului site-ului.</p>
        {!email && (
          <a className="primary-button" href="/admin/functionare">
            Autentificare în administrare
          </a>
        )}
        <a href="/">Vezi colecția</a>
      </main>
    );
  }
  return <OperationsPanel />;
}
