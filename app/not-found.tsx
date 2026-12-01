import type { Metadata } from 'next';
import { requestLanguage } from '@/lib/request-language';
import { pick } from '@/lib/site-language';
import NotFoundView from './not-found-view';
import './not-found.css';

export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return {
    title: pick(
      language,
      'Pagina nu există — Poetio',
      'Page not found — Poetio',
      'Page introuvable — Poetio',
      'Seite nicht gefunden — Poetio',
      'Página no encontrada — Poetio',
      'Pagina non trovata — Poetio',
    ),
    // The framework already marks every not-found answer noindex.
  };
}

export default async function NotFound() {
  return <NotFoundView language={await requestLanguage()} />;
}
