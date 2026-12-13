'use client';
import { useSyncExternalStore } from 'react';
import { readingPositionKey, restoredPage } from '@/lib/book-reading';
import { pick, withSiteLanguage } from '@/lib/site-language';
import type { SiteLanguage } from '@/lib/poem-types';

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener('pageshow', notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener('pageshow', notify);
  };
}
export default function ReadLink({
  id,
  fileId,
  language: l,
  className,
}: {
  id: string;
  fileId: string;
  language: SiteLanguage;
  className: string;
}) {
  const page = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return restoredPage(localStorage.getItem(readingPositionKey(fileId)), Number.MAX_SAFE_INTEGER);
      } catch {
        return 1;
      }
    },
    () => 1,
  );
  return (
    <a className={className} href={withSiteLanguage('/carti/' + id + '#lectura', l)}>
      {page > 1
        ? pick(
            l,
            'Continuă de la pagina',
            'Resume at page',
            'Reprendre à la page',
            'Weiter auf Seite',
            'Continuar en la página',
            'Riprendi da pagina',
          ) +
          ' ' +
          page
        : pick(
            l,
            'Citește gratuit',
            'Read for free',
            'Lire gratuitement',
            'Kostenlos lesen',
            'Leer gratis',
            'Leggi gratis',
          )}
    </a>
  );
}
