/* eslint-disable @next/next/no-html-link-for-pages -- Keep the existing full-document administration navigation. */
import type { Metadata } from 'next';
import { getAdminEmail } from '../../admin-auth';
import { isOwnerEmail } from '@/lib/access';
import CommentAdmin from './comment-admin';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Moderare comentarii — Poetio', robots: { index: false, follow: false } };

export default async function CommentAdminPage() {
  const email = await getAdminEmail();
  const signInHref = '/admin/comentarii';
  if (!isOwnerEmail(email))
    return (
      <main className="unavailable shell" lang="ro">
        <h1>Moderare comentarii</h1>
        <p>Doar proprietarul site-ului poate administra comentariile.</p>
        {!email && (
          <a className="primary-button" href={signInHref}>
            Autentificare în administrare
          </a>
        )}
        <a className="secondary-button" href="/">
          Vezi colecția
        </a>
      </main>
    );
  return <CommentAdmin signInHref={signInHref} />;
}
