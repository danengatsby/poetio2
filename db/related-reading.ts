import type { Database } from './poems';

// Page references belong to a specific PDF edition. Do not retain them if the file is replaced.
const links = [
  {
    file: 'ccd7a18f-7af1-42f7-8ef7-3527b40958d8',
    page: 101,
    video: '9236af2a-f00d-4bfe-8cc6-bac50dd7b3a5',
    title: 'Iubește-o, dar las-o sălbatică',
  },
];
export async function videoForBook(db: Database, file: string) {
  const entry = links.find(item => item.file === file);
  if (!entry) return;
  const video = await db
    .prepare('SELECT id,title FROM videos WHERE id=? AND title=?')
    .bind(entry.video, entry.title)
    .first<{ id: string; title: string }>();
  if (video) return { ...video, page: entry.page };
}
export async function bookForVideo(db: Database, id: string, title: string) {
  const entry = links.find(item => item.video === id && item.title === title);
  if (!entry) return;
  const book = await db
    .prepare('SELECT id,title FROM books WHERE file_id=? LIMIT 1')
    .bind(entry.file)
    .first<{ id: string; title: string }>();
  if (book) return { ...book, page: entry.page };
}

import { foldSearch } from '../lib/search-normalization';
import { poemPath } from '../lib/poem-path';
import { playlists } from '../lib/discovery';
import type { SiteLanguage } from '../lib/poem-types';

type Kind = 'poem' | 'video' | 'book';
export type Suggestion = { kind: Kind; id: string; title: string; path: string };
const topics = [
  ...playlists.map(p => p.stems),
  ['feme', 'muza', 'iubit'],
  ['singur', 'tacer'],
  ['moart', 'muri', 'uitar'],
  ['mister', 'tain', 'magie', 'vraji'],
  ['toamn', 'frunz', 'amurg'],
  ['stele', 'galaxi', 'univers', 'cerul'],
  ['iarna', 'zapad', 'fulg'],
  ['timp', 'vremii', 'ceas'],
  ['teama', 'frica'],
  ['despart', 'pleci', 'iert'],
];
type Entry = { id: string; title: string; description: string; label?: string };
function weights(item: Entry) {
  const heading = foldSearch(item.title),
    summary = foldSearch(item.description);
  return topics.map(stems => (stems.some(s => heading.includes(s)) ? 3 : stems.some(s => summary.includes(s)) ? 1 : 0));
}

// Compare originals so that changing the display language keeps the same recommendations.
// An association is thematic. Only the edition-checked links above claim a page number.
export async function suggestions(db: Database, kind: Kind, ids: string[], language: SiteLanguage) {
  if (!ids.length) return {};
  const prefix = language === 'ro' || language === 'en-US' ? 'translated' : language;
  const label = `CASE WHEN source_language<>? AND length(trim(${prefix}_content))>0 THEN ${prefix}_title ELSE title END`;
  const entries = await Promise.all(
    (['poem', 'video', 'book'] as const).map(async type => {
      const rows =
        type === 'poem'
          ? await db
              .prepare(`SELECT id,title,theme||' '||substr(content,1,1600) AS description,${label} AS label FROM poems`)
              .bind(language)
              .all<Entry>()
          : await db
              .prepare('SELECT id,title,description FROM ' + (type === 'video' ? 'videos' : 'books'))
              .all<Entry>();
      return rows.results.map(item => ({
        kind: type,
        id: item.id,
        title: item.label || item.title,
        path: type === 'poem' ? poemPath(item) : (type === 'book' ? '/carti/' : '/video/') + item.id,
        weights: weights(item),
      }));
    }),
  );
  const catalog = entries.flat();
  const result: Record<string, Suggestion[]> = {};
  for (const source of catalog.filter(s => s.kind === kind && ids.includes(s.id))) {
    const ranked = catalog
      .filter(t => t.kind !== kind)
      .map(target => ({ target, score: target.weights.reduce<number>((n, w, i) => n + w * source.weights[i], 0) }))
      .filter(t => t.score > 0)
      .sort((a, b) => b.score - a.score || a.target.id.localeCompare(b.target.id));
    const chosen: Suggestion[] = [];
    for (const {
      target: { kind, id, path, title },
    } of ranked) {
      if (!chosen.some(t => t.kind === kind)) chosen.push({ kind, id, path, title });
    }
    result[source.id] = chosen;
  }
  return result;
}
