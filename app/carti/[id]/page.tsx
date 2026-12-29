import type { Metadata } from 'next';
import { suggestions } from '@/db/related-reading';
import { notFound } from 'next/navigation';
import { getPoemDb } from '@/db/binding';
import { videoForBook } from '@/db/related-reading';
import { getBookShop, getShopSettings } from '@/db/shop';
import { publicShop } from '@/lib/shop';
import { availableOffers } from '@/lib/book-sale';
import { getBook } from '@/db/books';
import { withoutPurchaseLinks } from '@/lib/book-types';
import { validImageId } from '@/db/images';
import { requestLanguage } from '@/lib/request-language';
import { contentMetadata, contentPath, excerpt } from '@/lib/content-metadata';
import BooksView from '../books-view';
import { pick } from '@/lib/site-language';
export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ id: string }> };

async function read({ params }: Props) {
  const { id } = await params;
  if (!validImageId(id)) notFound();
  const book = await getBook(getPoemDb(), id);
  if (!book) notFound();
  const language = await requestLanguage();
  return { book, language };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { book, language } = await read(props);
  // Books have one editorial version. Locale follows the interface preference;
  // the saved title/description and canonical URL do not imply a translation.
  return contentMetadata({
    title: book.title,
    author: book.author,
    description: excerpt(
      book.description,
      pick(
        language,
        `${book.title} — Citește pe Poetio.`,
        `${book.title} — Read on Poetio.`,
        `${book.title} — À lire sur Poetio.`,
        `${book.title} — auf Poetio lesen.`,
        `${book.title} — léelo en Poetio.`,
        `${book.title} — leggilo su Poetio.`,
      ),
    ),
    path: contentPath('book', book.id),
    image:
      book.image_id || book.image_2_id
        ? `/api/images/${book.image_id || book.image_2_id}?w=1280`
        : '/assets/poetio-balloons.png',
    language,
    type: 'book',
    published: book.created_at,
    updated: book.updated_at,
  });
}

export default async function BookPage(props: Props) {
  const { book, language } = await read(props);
  const db = getPoemDb();
  const [settings, stock] = await Promise.all([getShopSettings(db), getBookShop(db, book.id)]);
  const offers = availableOffers(book, publicShop(settings), stock.stock === 0);
  return (
    <BooksView
      recommendations={await suggestions(getPoemDb(), 'book', [book.id], language)}
      relatedVideo={await videoForBook(getPoemDb(), book.file_id)}
      book={{ ...withoutPurchaseLinks(book), offers }}
      initialLanguage={language}
    />
  );
}
