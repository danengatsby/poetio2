import { getAdminEmail } from '../../admin-auth';
import { isOwnerEmail } from '@/lib/access';
import ReaderAdmin from './reader-admin';
export const dynamic = 'force-dynamic';
export const metadata = { title: 'Conturi · Poetio', robots: { index: false, follow: false } };

export default async function Page() {
  const email = await getAdminEmail();
  if (!email || !isOwnerEmail(email))
    return (
      <main className="unavailable shell" lang="ro">
        <h1>Acces restricționat</h1>
        <p>Autentifică-te ca administrator pentru a gestiona conturile.</p>
      </main>
    );
  return <ReaderAdmin email={email} />;
}
