import type { Metadata } from 'next';
import { authorProfile } from '@/lib/author-profile';
import { pageMetadata, safeJsonLd } from '@/lib/content-metadata';
import { getPoemDb } from '@/db/binding';
import { feedPoems } from '@/db/poem-collection';
import { listVideos } from '@/db/videos';
import { listBooks } from '@/db/books';
import { requestLanguage } from '@/lib/request-language';
import AuthorProfile from './author-profile';
import { pick } from '@/lib/site-language';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return pageMetadata({
    title: pick(
      language,
      'Dan Enache – biografie, poezii și cărți | Poetio',
      'Dan Enache – biography, poems and books | Poetio',
      'Dan Enache – biographie, poèmes et livres | Poetio',
      'Dan Enache – Biografie, Gedichte und Bücher | Poetio',
      'Dan Enache – biografía, poemas y libros | Poetio',
      'Dan Enache – biografia, poesie e libri | Poetio',
    ),
    description: pick(
      language,
      'Descoperă biografia poetului Dan Enache, citește o selecție de poezii despre iubire, memorie și vis și explorează cărțile și videoclipurile sale.',
      'Meet poet Dan Enache through his biography, a selection of poems about love, memory and dreams, and links to his books and videos.',
      'Découvrez la biographie du poète Dan Enache, ses poèmes sur l’amour, la mémoire et le rêve, ainsi que ses livres et ses vidéos.',
      'Lernen Sie den Dichter Dan Enache kennen. Lesen Sie seine Biografie und Gedichte über Liebe, Erinnerung und Träume und entdecken Sie seine Bücher und Videos.',
      'Conoce la biografía del poeta Dan Enache, lee sus poemas sobre el amor, la memoria y los sueños y descubre sus libros y vídeos.',
      'Scopri la biografia del poeta Dan Enache, leggi le sue poesie sull’amore, la memoria e i sogni ed esplora i suoi libri e video.',
    ),
    path: '/autor',
    language,
    image: { url: '/assets/dan-enache.jpg', width: 960, height: 960 },
  });
}

export default async function AuthorPage() {
  const language = await requestLanguage();
  const db = getPoemDb();
  const [choices, featuredVideo, featuredBook] = await Promise.all([
    feedPoems(db, language)
      .then(poems =>
        poems
          .filter(poem => poem.author === 'Dan Enache')
          .slice(0, 3)
          .map(({ path, title, theme }) => ({ path, title, theme })),
      )
      .catch(() => []),
    listVideos(db, false)
      .then(videos => videos.find(video => video.author === 'Dan Enache'))
      .catch(() => undefined),
    listBooks(db)
      .then(books => books.find(book => book.author === 'Dan Enache'))
      .catch(() => undefined),
  ]);
  const person = authorProfile(language);
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd({
            '@context': 'https://schema.org',
            '@type': 'ProfilePage',
            url: person.url,
            inLanguage: language,
            mainEntity: person,
          }),
        }}
      />
      <AuthorProfile
        choices={choices}
        featuredVideo={
          featuredVideo
            ? {
                id: featuredVideo.id,
                title: featuredVideo.title,
                file_id: featuredVideo.file_id,
                themes: featuredVideo.themes,
                content_language: featuredVideo.content_language,
              }
            : undefined
        }
        featuredBook={
          featuredBook
            ? {
                id: featuredBook.id,
                title: featuredBook.title,
                author: featuredBook.author,
                image_id: featuredBook.image_id,
                image_2_id: featuredBook.image_2_id,
                price_1: featuredBook.price_1,
                price_2: featuredBook.price_2,
              }
            : undefined
        }
        initialLanguage={language}
        portrait={{ src: '/assets/dan-enache.jpg', width: 960, height: 960 }}
      />
    </>
  );
}
