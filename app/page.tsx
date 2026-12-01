import { getAdminEmail } from './admin-auth';
import type { Metadata } from 'next';
import Link from 'next/link';
import { languagePath, pageMetadata, safeJsonLd, siteIntro, siteOrigin } from '@/lib/content-metadata';
import { biographySource } from '@/lib/dan-enache';
import type { SiteLanguage } from '@/lib/poem-types';
import { siteCopy } from '@/lib/site-language';
import { requestLanguage } from '@/lib/request-language';
import { isOwnerEmail } from '@/lib/access';
import { getPoemDb } from '@/db/binding';
import { listPoemCards } from '@/db/poem-collection';
import { type CollectionParams, type PoemCollection } from '@/lib/poem-collection';
import Showcase from './showcase';
export const dynamic = 'force-dynamic';
export async function generateMetadata(): Promise<Metadata> {
  const language = await requestLanguage();
  return pageMetadata({ ...siteIntro[language], path: '/', language });
}
// Search engines read the site's name and its author from here (each poem page describes its poem).
function siteJsonLd(language: SiteLanguage) {
  const person = siteOrigin + '/autor#person';
  return safeJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': siteOrigin + '/#website',
        name: 'Poetio',
        url: siteOrigin + languagePath('/', language),
        description: siteIntro[language].description,
        inLanguage: language,
        author: { '@id': person },
      },
      {
        '@type': 'Person',
        '@id': person,
        name: 'Dan Enache',
        url: siteOrigin + languagePath('/autor', language),
        image: siteOrigin + '/assets/dan-enache.jpg',
        jobTitle: 'Poet',
        sameAs: [biographySource],
      },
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
  try {
    collection = await listPoemCards(getPoemDb(), params, language);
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
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: siteJsonLd(language) }} />
      <Showcase
        collection={collection}
        canAdmin={canAdmin}
        initialPoem={typeof params.poem === 'string' ? params.poem : undefined}
      />
    </>
  );
}
