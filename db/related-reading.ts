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
import { isExtraLanguage, type SiteLanguage } from '../lib/poem-types';
import { SITE_LANGUAGES } from '../lib/site-language';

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
type Labels = Partial<Record<SiteLanguage, string | null>>;
type Entry = { id: string; title: string; description: string } & Labels;
type Candidate = Suggestion & { labels: Labels; weights: number[]; matches?: Candidate[] };
type Catalog = Map<Kind, Map<string, Candidate>>;
function weights(item: Pick<Entry, 'title' | 'description'>) {
  const heading = foldSearch(item.title),
    summary = foldSearch(item.description);
  return topics.map(stems => (stems.some(s => heading.includes(s)) ? 3 : stems.some(s => summary.includes(s)) ? 1 : 0));
}

// Keep only titles and topic weights. The original title determines the permanent address.
const poemLabels = SITE_LANGUAGES.map(language => {
  const prefix = isExtraLanguage(language) ? language : 'translated';
  return `CASE WHEN source_language<>? AND length(trim(${prefix}_content))>0 THEN ${prefix}_title END AS "${language}"`;
}).join(', ');

async function loadCatalog(db: Database): Promise<Catalog> {
  const [poems, videos, books] = await Promise.all([
    db
      .prepare(`SELECT id,title,theme||' '||substr(content,1,1600) AS description,${poemLabels} FROM poems`)
      .bind(...SITE_LANGUAGES)
      .all<Entry>(),
    db.prepare('SELECT id,title,description FROM videos').all<Entry>(),
    db.prepare('SELECT id,title,description FROM books').all<Entry>(),
  ]);
  const catalog: Catalog = new Map();
  for (const [kind, rows] of [
    ['poem', poems],
    ['video', videos],
    ['book', books],
  ] as const) {
    const group = new Map<string, Candidate>();
    for (const item of rows.results) {
      const { id, title, description, ...labels } = item;
      group.set(id, {
        kind,
        id,
        title,
        labels,
        path: kind === 'poem' ? poemPath(item) : (kind === 'book' ? '/carti/' : '/video/') + id,
        weights: weights({ title, description }),
      });
    }
    catalog.set(kind, group);
  }
  return catalog;
}

// Editorial triggers append a history row on insert, edit, restore and delete, even from
// another connection. Visits, orders and comments leave this indexed version unchanged.
const catalogs = new WeakMap<Database, { version: number; pending: Promise<Catalog> }>();
async function currentCatalog(db: Database) {
  const row = await db
    .prepare('SELECT coalesce(max(id), 0) AS version FROM content_history')
    .first<{ version: number }>();
  const version = row!.version;
  const cached = catalogs.get(db);
  if (cached?.version === version) return cached.pending;
  const pending = loadCatalog(db);
  catalogs.set(db, { version, pending });
  try {
    return await pending;
  } catch (error) {
    if (catalogs.get(db)?.pending === pending) catalogs.delete(db);
    throw error;
  }
}

// Pick the strongest association in each other category, breaking ties by id.
function bestMatches(catalog: Catalog, source: Candidate) {
  const winners: { score: number; target: Candidate }[] = [];
  for (const [kind, group] of catalog) {
    if (kind === source.kind) continue;
    let best: { score: number; target: Candidate } | undefined;
    for (const target of group.values()) {
      const score = target.weights.reduce((n, w, i) => n + w * source.weights[i], 0);
      if (
        score &&
        (!best || score > best.score || (score === best.score && target.id.localeCompare(best.target.id) < 0))
      )
        best = { score, target };
    }
    if (best) winners.push(best);
  }
  return winners.sort((a, b) => b.score - a.score || a.target.id.localeCompare(b.target.id)).map(w => w.target);
}

export async function suggestions(db: Database, kind: Kind, ids: string[], language: SiteLanguage) {
  const result: Record<string, Suggestion[]> = {};
  if (!ids.length) return result;
  const catalog = await currentCatalog(db);
  const sources = catalog.get(kind)!;
  for (const id of ids) {
    const source = sources.get(id);
    if (!source) continue;
    source.matches ??= bestMatches(catalog, source);
    result[id] = source.matches.map(target => ({
      kind: target.kind,
      id: target.id,
      path: target.path,
      title: target.labels[language] || target.title,
    }));
  }
  return result;
}
