import { suggestions } from '@/db/related-reading';
import { notFound, permanentRedirect } from 'next/navigation';
import { nextPoem } from '@/db/poem-collection';
import { getPoemDb } from '@/db/binding';
import { findPoemByRef } from '@/db/poems';
import { poemPath } from '@/lib/poem-path';
import { poemVersion } from '@/lib/poem-languages';
import { requestLanguage } from '@/lib/request-language';
import { collectionReturnHref } from '@/lib/poem-collection';
import { safeJsonLd, siteOrigin } from '@/lib/content-metadata';
import { poemMetadata } from '@/lib/poem-metadata';
import ContentDetail from '../../content-detail';
import { isSiteLanguage, pick } from '@/lib/site-language';
export const dynamic = 'force-dynamic';
type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lang?: string; parallel?: string; returnTo?: string }>;
};
async function read(props: Props) {
  const { id: ref } = await props.params;
  const poem = await findPoemByRef(getPoemDb(), ref);
  if (!poem) notFound();
  const search = await props.searchParams;
  // An id address, or a title the poem no longer has: move to its current address for good.
  const path = poemPath(poem);
  if ('/poeme/' + ref !== path) {
    const query = new URLSearchParams();
    if (isSiteLanguage(search.parallel)) query.set('parallel', search.parallel);
    if (search.lang) query.set('lang', search.lang);
    if (search.returnTo) query.set('returnTo', search.returnTo);
    permanentRedirect(path + (query.size ? '?' + query : ''));
  }
  const language = await requestLanguage();
  const first = poemVersion(poem, language) ? language : poem.source_language;
  const parallel =
    isSiteLanguage(search.parallel) && search.parallel !== first && poemVersion(poem, search.parallel)
      ? search.parallel
      : undefined;
  return { poem, language, parallel, backHref: collectionReturnHref(search.returnTo, language) };
}
export async function generateMetadata(props: Props) {
  const { poem, language } = await read(props);
  return poemMetadata(poem, language);
}
export default async function PoemPage(props: Props) {
  const { poem, language, parallel, backHref } = await read(props);
  const recommendation = await nextPoem(getPoemDb(), poem, language);
  const version = poemVersion(poem, language) ?? poem;
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd({
            '@context': 'https://schema.org',
            '@type': 'CreativeWork',
            name: version.title,
            author: { '@type': 'Person', name: poem.author },
            inLanguage: poemVersion(poem, language) ? language : poem.source_language,
            url:
              siteOrigin +
              poemPath(poem) +
              pick(language, '', '?lang=en-US', '?lang=fr', '?lang=de', '?lang=es', '?lang=it'),
            datePublished: new Date(poem.created_at).toISOString(),
            dateModified: new Date(poem.updated_at).toISOString(),
          }),
        }}
      />
      <ContentDetail
        recommendations={await suggestions(getPoemDb(), 'poem', [poem.id], language)}
        initialParallel={parallel}
        poem={poem}
        language={language}
        backHref={backHref}
        recommendation={recommendation}
      />
    </>
  );
}
