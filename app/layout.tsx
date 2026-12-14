import { getPoemDb } from '@/db/binding';
import { currentReader } from '@/db/readers';
import { ReaderProvider } from './reader-account';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { isOwnerEmail } from '@/lib/access';
import { getAdminEmail } from './admin-auth';
import { AdminVisibilityProvider } from './admin-visibility';
import { NONCE_HEADER } from '@/lib/security-headers';
import { siteIntro } from '@/lib/content-metadata';
import { requestLanguage } from '@/lib/request-language';
import ThemeProvider from './theme-provider';
import VisitTracker from './visit-tracker';
import './globals.css';
import './showcase.css';
import './admin.css';
import './theme.css';
import './language.css';
export async function generateMetadata(): Promise<Metadata> {
  return siteIntro[await requestLanguage()];
}
export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const language = await requestLanguage();
  const canAdmin = isOwnerEmail(await getAdminEmail());
  // The theme script runs before the page appears; the policy needs it to carry this page's nonce (proxy.ts).
  const requestHeaders = await headers();
  const nonce = requestHeaders.get(NONCE_HEADER) ?? undefined;
  const cookie = requestHeaders.get('cookie');
  const reader = cookie?.includes('__Host-poetio-reader=') ? await currentReader(getPoemDb(), cookie) : null;
  return (
    <html lang={language} suppressHydrationWarning>
      <body>
        {/* favicon.ico for crawlers and older browsers; the SVG wherever it is supported. Not in the
            metadata: React reuses its tags by position when the page changes, and an alternate link
            turned into an icon for a moment makes the browser fetch the page as an image. */}
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <ThemeProvider nonce={nonce}>
          <AdminVisibilityProvider visible={canAdmin}>
            <ReaderProvider initial={reader}>{children}</ReaderProvider>
          </AdminVisibilityProvider>
        </ThemeProvider>
        <VisitTracker />
      </body>
    </html>
  );
}
