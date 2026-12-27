import type { Metadata } from 'next';
import { getPoemDb } from '@/db/binding';
import { getShopSettings } from '@/db/shop';
import { publicShop } from '@/lib/shop';
import { saleVariants } from '@/lib/book-sale';
import { withoutPurchaseLinks } from '@/lib/book-types';
import { listBooks } from '@/db/books';
import { isOwnerEmail } from '@/lib/access';
import { pageMetadata } from '@/lib/content-metadata';
import { requestLanguage } from '@/lib/request-language';
import { getAdminEmail } from '../admin-auth';
import BooksView, { type LibraryBook } from './books-view';
import { pick } from '@/lib/site-language';
export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return pageMetadata({
    title: pick(
      language,
      'Cărți de Dan Enache – lectură online | Poetio',
      'Books by Dan Enache – read online | Poetio',
      'Livres de Dan Enache à lire en ligne | Poetio',
      'Bücher von Dan Enache online lesen | Poetio',
      'Libros de Dan Enache para leer en línea | Poetio',
      'Libri di Dan Enache da leggere online | Poetio',
    ),
    description: pick(
      language,
      'Citește online volumele lui Dan Enache. Descoperă cele 50 de poeme de dragoste din „Pentru tine, femeie” și răsfoiește celelalte cărți.',
      'Explore books by Dan Enache in Romanian. Read the 50 love poems in “Pentru tine, femeie” and browse other titles online.',
      'Découvrez les livres de Dan Enache en roumain. Lisez les 50 poèmes d’amour de « Pentru tine, femeie » et parcourez les autres titres.',
      'Lesen Sie die Bücher von Dan Enache auf Rumänisch. Entdecken Sie die 50 Liebesgedichte aus „Pentru tine, femeie“ und weitere Titel.',
      'Descubre los libros de Dan Enache en rumano. Lee los 50 poemas de amor de «Pentru tine, femeie» y explora otros títulos en línea.',
      'Scopri i libri di Dan Enache in romeno. Leggi le 50 poesie d’amore di «Pentru tine, femeie» e sfoglia gli altri titoli online.',
    ),
    path: '/carti',
    language,
  });
}
export default async function BooksPage() {
  const language = await requestLanguage();
  const canAdmin = isOwnerEmail(await getAdminEmail());
  let books: LibraryBook[] = [];
  let failed = false;
  try {
    const db = getPoemDb();
    const [items, settings] = await Promise.all([listBooks(db), getShopSettings(db)]);
    const shop = publicShop(settings);
    const sentences = new Intl.Segmenter(language, { granularity: 'sentence' });
    books = items
      .map(item => {
        const offer =
          shop.ready && !item.sold_out && !item.sale_disabled
            ? saleVariants(item).find(variant => variant.price.endsWith(' ' + shop.currency))
            : undefined;
        const description = sentences.segment(item.description.trim()).containing(0)?.segment.trim() ?? '';
        const poetry = /\b(poem|poezi|poetry|poème|gedicht|poes[ií])/iu.test(item.title + ' ' + item.description);
        return { ...withoutPurchaseLinks(item), description, offer, poetry };
      })
      .sort((a, b) => Number(b.poetry) - Number(a.poetry));
  } catch (error) {
    console.error('Book collection unavailable', error);
    failed = true;
  }
  return <BooksView books={books} initialLanguage={language} canAdmin={canAdmin} failed={failed} />;
}
