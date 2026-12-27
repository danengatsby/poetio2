import { ensureInitialPoems, ensureLanguageVariants, type Database } from './poems';
import { availableLanguages, versionColumns, type VersionFlags } from './poem-collection';
import { collectionPath, POEM_PAGE_SIZE } from '../lib/poem-collection';
import type { SiteLanguage } from '../lib/poem-types';
import { SITE_LANGUAGES } from '../lib/site-language';
import { poemPath } from '../lib/poem-path';

/** A public page; `languages` lists its language versions, or is null for a page with one address (films, books). */
export type SitemapEntry = { path: string; updated: number; languages: readonly SiteLanguage[] | null };

export async function sitemapEntries(db: Database): Promise<SitemapEntry[]> {
  await ensureInitialPoems(db);
  await ensureLanguageVariants(db);
  // Which versions exist is decided inside SQLite, so poem texts never leave it here.
  const poems = await db
    .prepare(`SELECT id, title, updated_at AS updated, ${versionColumns} FROM poems`)
    .all<{ id: string; title: string; updated: number } & VersionFlags>();
  const pages = Math.max(1, Math.ceil(poems.results.length / POEM_PAGE_SIZE));
  const others = await db
    .prepare(
      `SELECT '/video/' || id AS path, updated_at AS updated FROM videos
    UNION ALL SELECT '/carti/' || id AS path, updated_at AS updated FROM books`,
    )
    .all<{ path: string; updated: number }>();
  return [
    ...[...Array.from({ length: pages }, (_, index) => collectionPath(index + 1)), '/video', '/carti', '/autor'].map(
      path => ({ path, updated: 0, languages: SITE_LANGUAGES }),
    ),
    ...poems.results.map(poem => ({
      path: poemPath(poem),
      updated: poem.updated,
      languages: availableLanguages(poem),
    })),
    // A film or a book has one text, its original, so it keeps one address: the other site languages
    // only translate the page around it and name that address as canonical (see the pages' metadata).
    ...others.results.map(({ path, updated }) => ({ path, updated, languages: null })),
  ];
}
