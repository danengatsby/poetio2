import { suggestions } from '@/db/related-reading';
import { getAdminEmail } from './admin-auth';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect, notFound } from 'next/navigation';
import {
  feedAlternate,
  poemHref,
  languagePath,
  pageMetadata,
  safeJsonLd,
  siteIntro,
  siteOrigin,
} from '@/lib/content-metadata';
import { authorProfile } from '@/lib/author-profile';
import type { SiteLanguage } from '@/lib/poem-types';
import { pick, siteCopy } from '@/lib/site-language';
import { requestLanguage } from '@/lib/request-language';
import { isOwnerEmail } from '@/lib/access';
import { getPoemDb } from '@/db/binding';
import { discovery, listPoemCards, poemCount } from '@/db/poem-collection';
import { findPoemByRef } from '@/db/poems';
import { poemPath } from '@/lib/poem-path';
import { poemMetadata } from '@/lib/poem-metadata';
import {
  POEM_PAGE_SIZE,
  collectionPath,
  collectionQuery,
  hasCollectionFilters,
  collectionHref,
  type CollectionParams,
  type PoemCollection,
} from '@/lib/poem-collection';
import Showcase from './showcase';
export const dynamic = 'force-dynamic';
/** The poem a ?poem= value names: its title address (roata-de-fum-si-stele-a7407c3a) or, in older links, its id. */
async function selectedPoem(params: CollectionParams) {
  return typeof params.poem === 'string' && params.poem ? findPoemByRef(getPoemDb(), params.poem) : null;
}
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<CollectionParams>;
}): Promise<Metadata> {
  const language = await requestLanguage();
  const params = await searchParams;
  // The collection opened on a poem previews that poem when shared, and names its page as canonical.
  try {
    const poem = await selectedPoem(params);
    if (poem) return poemMetadata(poem, language);
  } catch (error) {
    console.error('Selected poem unavailable for metadata', error);
  }
  const { filters, page } = collectionQuery(params, language);
  // Searches and combinations of filters are reading tools, not versions of the home page.
  if (hasCollectionFilters(filters)) {
    const title = pick(
      language,
      'Selecție de poezii',
      'Selected poems',
      'Sélection de poèmes',
      'Gedichtauswahl',
      'Selección de poemas',
      'Selezione di poesie',
    );
    return {
      title: title + ' | Poetio',
      robots: { index: false, follow: true },
      alternates: { types: feedAlternate(language) },
    };
  }
  let current = page;
  if (page > 1) {
    try {
      current = Math.min(page, Math.max(1, Math.ceil((await poemCount(getPoemDb())) / POEM_PAGE_SIZE)));
    } catch (error) {
      console.error('Collection size unavailable for metadata', error);
      return { ...siteIntro[language], robots: { index: false, follow: true } };
    }
  }
  const metadata = collectionMetadata(language, current);
  if (current === 1) metadata.verification = { google: '_-VoqpmBerqC54h4QYm40FrQX_jIs3IcMuT-U2nNpAI' };
  return metadata;
}
function collectionMetadata(language: SiteLanguage, page: number) {
  const { title, description } = siteIntro[language];
  const label = pick(language, 'Pagina', 'Page', 'Page', 'Seite', 'Página', 'Pagina') + ' ' + page;
  return pageMetadata({
    title: page === 1 ? title : title.replace(' | Poetio', ' – ' + label + ' | Poetio'),
    description: page === 1 ? description : label + '. ' + description,
    path: collectionPath(page),
    language,
  });
}

function siteJsonLd(language: SiteLanguage, collection: PoemCollection) {
  const { page, poems, filters } = collection;
  const person = authorProfile(language);
  const site = siteOrigin + '/#website';
  const url = siteOrigin + languagePath(collectionPath(page), language);
  return safeJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': site,
        name: 'Poetio',
        url: siteOrigin + languagePath('/', language),
        description: siteIntro[language].description,
        inLanguage: language,
        author: { '@id': person['@id'] },
      },
      person,
      ...(!hasCollectionFilters(filters) && poems.length
        ? [
            {
              '@type': 'CollectionPage',
              '@id': url + '#collection',
              url,
              name: collectionMetadata(language, page).title,
              inLanguage: language,
              isPartOf: { '@id': site },
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: poems.map((poem, index) => ({
                  '@type': 'ListItem',
                  position: index + 1,
                  name: poem.title,
                  url: siteOrigin + languagePath(poem.path, poem.language),
                })),
              },
            },
          ]
        : []),
    ],
  });
}
export default async function Home({ searchParams }: { searchParams: Promise<CollectionParams> }) {
  const params = await searchParams;
  const language = await requestLanguage();
  const copy = siteCopy[language];
  const email = await getAdminEmail();
  const canAdmin = isOwnerEmail(email);
  let collection: PoemCollection | null = null;
  let initialPoem: string | undefined;
  let requested: Awaited<ReturnType<typeof selectedPoem>> = null;
  try {
    requested = await selectedPoem(params);
    initialPoem = requested?.id;
    collection = await listPoemCards(getPoemDb(), { ...params, poem: initialPoem }, language);
    if (!initialPoem && params.last === '1') initialPoem = collection.poems.at(-1)?.id;
  } catch (error) {
    console.error('Collection unavailable', error);
  }
  if (collection === null)
    return (
      <main className="unavailable shell">
        <Link href="/" prefetch={false} className="wordmark">
          Poetio<span>✳</span>
        </Link>
        <h1>{copy.unavailableTitle}</h1>
        <p>{copy.unavailable}</p>
        <a className="primary-button" href="">
          {copy.retry}
        </a>
        {canAdmin && (
          <Link className="secondary-button" href="/admin" prefetch={false}>
            {copy.administration}
          </Link>
        )}
      </main>
    );
  if (typeof params.poem === 'string' && params.poem && !requested) notFound();
  if (requested && !collection.poems.some(card => card.id === requested.id)) {
    redirect(poemHref(poemPath(requested), language, collectionHref(collection.filters, collection.page)));
  }
  const explore = await discovery(getPoemDb(), collection).catch(error => {
    console.error('Discovery unavailable', error);
    return { titleCount: collection.total, related: [] };
  });
  // The full filtered sequence stays on the server.
  const visible = { ...collection, sequence: undefined };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd(language, collection) }} />
      <Showcase
        recommendations={await suggestions(
          getPoemDb(),
          'poem',
          collection.poems.map(p => p.id),
          language,
        )}
        explore={explore}
        collection={visible}
        canAdmin={canAdmin}
        initialPoem={initialPoem}
      />
    </>
  );
}
