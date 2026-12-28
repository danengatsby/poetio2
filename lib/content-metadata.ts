import type { Metadata } from 'next';
import type { SiteLanguage } from './poem-types';
import { pick, SITE_LANGUAGES } from './site-language';
export const siteOrigin = 'https://poetio.cloud';
/** A film's or a book's page. A poem's page is named after its title: poemPath (lib/poem-path.ts). */
export const contentPath = (kind: 'video' | 'book', id: string) =>
  `${kind === 'book' ? '/carti' : '/video'}/${encodeURIComponent(id)}`;
/** A poem's page (`path` from poemPath) in a site language, remembering where the reader came from. */
export function poemHref(path: string, language: SiteLanguage, returnTo: string) {
  // A fragment stays in this tab, including when opening a recommendation in
  // a new tab. Changing filters never creates new request URLs for that poem.
  // Explicit language also overrides a different language stored in a cookie.
  return path + '?lang=' + language + '#' + new URLSearchParams({ returnTo });
}

export function excerpt(text: string, fallback: string) {
  const plain = text.replace(/\s+/g, ' ').trim();
  return plain ? (plain.length > 157 ? plain.slice(0, 157).trimEnd() + '…' : plain) : fallback;
}
export function contentMetadata({
  title,
  author,
  description,
  path,
  image,
  language,
  updated,
  published,
  video,
  type = 'article',
  languages,
}: {
  title: string;
  author: string;
  description: string;
  path: string;
  image: string;
  language: SiteLanguage;
  updated: number;
  published: number;
  video?: string;
  type?: 'article' | 'book';
  /** Language versions of the page; without them the page has one address (books). */
  languages?: readonly SiteLanguage[];
}): Metadata {
  const url = siteOrigin + (languages ? languagePath(path, language) : path);
  return {
    title: `${title} — ${author ? author + ' · ' : ''}Poetio`,
    description,
    authors: author ? [{ name: author }] : undefined,
    alternates: {
      canonical: url,
      ...(languages ? { languages: languageAlternates(path, languages) } : {}),
      types: feedAlternate(language),
    },
    openGraph: {
      title,
      description,
      url,
      siteName: 'Poetio',
      locale: pick(language, 'ro_RO', 'en_US', 'fr_FR', 'de_DE', 'es_ES', 'it_IT'),
      images: [{ url: siteOrigin + image, alt: title }],
      ...(video
        ? { type: 'video.other' as const, videos: [{ url: siteOrigin + video }] }
        : type === 'book'
          ? { type: 'book' as const }
          : {
              type: 'article' as const,
              publishedTime: new Date(published).toISOString(),
              modifiedTime: new Date(updated).toISOString(),
              authors: author ? [author] : undefined,
            }),
    },
    twitter: { card: 'summary_large_image', title, description, images: [siteOrigin + image] },
    robots: { index: true, follow: true },
  };
}
/** The site's own name and introduction: the home page and the default for every page. */
export const siteIntro = {
  ro: {
    title: 'Poezii și recitări audio de Dan Enache | Poetio',
    description:
      'Citește poezii de Dan Enache despre iubire, dor și amintiri. Ascultă recitările audio, caută după un vers sau compară poemele cu traducerile lor.',
  },
  'en-US': {
    title: 'Poems and audio readings by Dan Enache | Poetio',
    description:
      'Read poems by Dan Enache about love, longing and memory. Listen to recordings, search by a line of verse or compare translations side by side.',
  },
  fr: {
    title: 'Poèmes et lectures audio de Dan Enache | Poetio',
    description:
      'Découvrez les poèmes de Dan Enache sur l’amour, le manque et les souvenirs. Écoutez les lectures ou comparez les traductions avec les textes originaux.',
  },
  de: {
    title: 'Gedichte und Lesungen von Dan Enache | Poetio',
    description:
      'Entdecken Sie Gedichte von Dan Enache über Liebe, Sehnsucht und Erinnerung. Hören Sie Lesungen und vergleichen Sie Original und Übersetzung.',
  },
  es: {
    title: 'Poemas y lecturas en audio de Dan Enache | Poetio',
    description:
      'Lee poemas de Dan Enache sobre el amor, la nostalgia y los recuerdos. Escucha las lecturas, busca un verso o compara las traducciones con el original.',
  },
  it: {
    title: 'Poesie e letture audio di Dan Enache | Poetio',
    description:
      'Leggi le poesie di Dan Enache sull’amore, la nostalgia e i ricordi. Ascolta le letture, cerca un verso o confronta le traduzioni con il testo originale.',
  },
} as const;

/** Keep pagination in every alternate and use the same query order as the reader. */
export function languagePath(path: string, language: SiteLanguage) {
  if (language === 'ro') return path;
  const [base, query] = path.split('?');
  return base + '?lang=' + language + (query ? '&' + query : '');
}

export function languageAlternates(path: string, languages: readonly SiteLanguage[] = SITE_LANGUAGES) {
  const fallback = languages.includes('ro') ? 'ro' : (languages[0] ?? 'ro');
  return Object.fromEntries([
    ...languages.map(language => [language, siteOrigin + languagePath(path, language)]),
    ['x-default', siteOrigin + languagePath(path, fallback)],
  ]) as Record<string, string>;
}

export const feedTitle = (language: SiteLanguage) =>
  `Poetio — ${pick(language, 'Poeme', 'Poems', 'Poèmes', 'Gedichte', 'Poemas', 'Poesie')}`;

/**
 * The RSS feed of new poems, announced in every page's head in the page's language.
 * A plain address: vinext renders alternates.types only as strings, not { url, title }.
 */
export const feedAlternate = (language: SiteLanguage) => ({
  'application/rss+xml': siteOrigin + languagePath('/feed.xml', language),
});

/** Canonical address, language versions and sharing preview of a collection page (/, /carti, /video, /autor). */
export function pageMetadata({
  title,
  description,
  path,
  language,
  image = { url: '/assets/poetio-balloons.png', width: 2048, height: 683 },
}: {
  title: string;
  description: string;
  path: string;
  language: SiteLanguage;
  image?: { url: string; width: number; height: number };
}): Metadata {
  const url = (lang: SiteLanguage) => siteOrigin + languagePath(path, lang);
  return {
    title,
    description,
    alternates: {
      canonical: url(language),
      languages: languageAlternates(path),
      types: feedAlternate(language),
    },
    openGraph: {
      title,
      description,
      url: url(language),
      siteName: 'Poetio',
      locale: pick(language, 'ro_RO', 'en_US', 'fr_FR', 'de_DE', 'es_ES', 'it_IT'),
      type: 'website',
      images: [{ ...image, url: siteOrigin + image.url, alt: title }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [siteOrigin + image.url] },
  };
}

export const safeJsonLd = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');
