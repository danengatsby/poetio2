import { catalogSummary } from '../lib/catalog-summaries';
import { type Discovery, suggestWord, playlists } from '../lib/discovery';
import { foldSearch } from '../lib/search-normalization';
import { textMatch } from '../lib/book-text';
import { SITE_LANGUAGES } from '../lib/site-language';
import { poemVersion, poemRecording } from '../lib/poem-languages';
import { audioField, AUDIO_FIELDS, type AudioField } from '../lib/poem-audio';
import { rebuildPendingPoemSearch } from './poem-search-index';
import { ensureInitialPoems, ensureLanguageVariants, type Database } from './poems';
import {
  POEM_PAGE_SIZE,
  collectionQuery,
  type CollectionParams,
  type PoemCard,
  type PoemCollection,
} from '../lib/poem-collection';
import { EXTRA_LANGUAGES, isExtraLanguage, type SiteLanguage, type Poem } from '../lib/poem-types';
import { searchPredicate } from '../lib/poem-search';
import { poemPath } from '../lib/poem-path';

/** SQL that is true when a version (translated, fr, de…) has both a title and a text. */
export const present = (prefix: string) =>
  `(length(trim(coalesce(${prefix}_title, ''))) > 0 AND length(trim(coalesce(${prefix}_content, ''), char(9)||char(10)||char(13)||' ')) > 0)`;

// Choose the same version for card labels, theme counts and reading suggestions.
function poemColumns(language: SiteLanguage) {
  const extra = isExtraLanguage(language) ? language : null;
  const prefix = extra ?? 'translated';
  const available = present('poems.' + prefix);
  const use = extra ? available : `(source_language <> '${language === 'ro' ? 'ro' : 'en-US'}' AND ${available})`;
  const display = (column: string, table = 'poems') =>
    `CASE WHEN ${use} THEN coalesce(${table}.${prefix}_${column}, '') ELSE ${table}.${column} END`;
  return { available, display, locale: `CASE WHEN ${use} THEN '${language}' ELSE source_language END` };
}

export async function feedPoems(db: Database, language: SiteLanguage) {
  await ensureInitialPoems(db);
  await ensureLanguageVariants(db);
  const { display } = poemColumns(language);
  const rows = await db
    .prepare(
      `SELECT id,poems.title AS source_title,author,created_at,updated_at,${display('title')} AS title,${display('theme')} AS theme,${display('content')} AS content FROM poems ORDER BY created_at DESC,id ASC LIMIT 50`,
    )
    .all<{
      id: string;
      source_title: string;
      author: string;
      created_at: number;
      updated_at: number;
      title: string;
      theme: string;
      content: string;
    }>();
  return rows.results.map(({ source_title, ...poem }) => ({
    ...poem,
    path: poemPath({ id: poem.id, title: source_title }),
  }));
}

export async function nextPoem(db: Database, current: { id: string; created_at: number }, language: SiteLanguage) {
  const { display, locale } = poemColumns(language);
  // Cycle forward in collection order, giving poems on the same original theme priority.
  await rebuildPendingPoemSearch(db);
  const next = await db
    .prepare(
      `SELECT poems.id, poems.title AS source_title, ${display('title')} AS title, ${locale} AS language,
      CASE WHEN current.theme <> '' AND candidate.theme = current.theme THEN ${display('theme')} ELSE '' END AS theme
    FROM poems JOIN poem_search AS candidate ON candidate.poem_id = poems.id
    JOIN poem_search AS current ON current.poem_id = ?
    WHERE poems.id <> ?
    ORDER BY (current.theme <> '' AND candidate.theme = current.theme) DESC,
      (poems.created_at, poems.id) > (?, ?) DESC, poems.created_at, poems.id LIMIT 1`,
    )
    .bind(current.id, current.id, current.created_at, current.id)
    .first<Pick<PoemCard, 'id' | 'title' | 'language' | 'theme'> & { source_title: string }>();
  if (!next) return null;
  const { source_title, ...poem } = next;
  return { ...poem, path: poemPath({ id: poem.id, title: source_title }) };
}

// Send just the matching fragment when the selected translation has no hit.
async function translatedHits(db: Database, cards: PoemCard[], query: string) {
  const missing = cards.filter(row => !textMatch(row.title, query) && !textMatch(row.content, query));
  if (!missing.length) return;
  const versions = await db
    .prepare(
      `SELECT id,source_language,title,content,translated_title,translated_content,fr_title,fr_content,de_title,de_content,es_title,es_content,it_title,it_content FROM poems WHERE id IN (${missing.map(() => '?').join(',')})`,
    )
    .bind(...missing.map(p => p.id))
    .all<Poem>();
  for (const poem of versions.results) {
    const card = missing.find(c => c.id === poem.id)!;
    for (const language of SITE_LANGUAGES) {
      const version = poemVersion(poem, language);
      if (!version) continue;
      const verse = textMatch(version.content, query);
      const match = verse ?? textMatch(version.title, query);
      if (!match) continue;
      const text = verse ? version.content : version.title;
      const start = Math.max(0, match.start - 42),
        end = Math.min(text.length, match.end + 52);
      card.match = {
        language,
        inTitle: !verse,
        excerpt: (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : ''),
      };
      break;
    }
  }
}

export async function listPoemCards(
  db: Database,
  params: CollectionParams = {},
  fallback: SiteLanguage = 'ro',
): Promise<PoemCollection> {
  await ensureInitialPoems(db);
  await ensureLanguageVariants(db);
  const { filters, page: requestedPage } = collectionQuery(params, fallback);
  await rebuildPendingPoemSearch(db);
  const conditions: string[] = [],
    bindings: string[] = [];
  if (filters.q) {
    const search = searchPredicate(
      'poem_search',
      [
        'title',
        'content',
        'translated_title',
        'translated_content',
        ...EXTRA_LANGUAGES.flatMap(language => [`${language}_title`, `${language}_content`]),
      ],
      filters.q,
    );
    conditions.push(`id IN (SELECT poem_id FROM poem_search WHERE ${search.sql})`);
    bindings.push(...search.bindings);
  }
  const { available, display, locale } = poemColumns(filters.language);
  if (filters.translation !== 'all') conditions.push(filters.translation === 'with' ? available : `NOT ${available}`);
  if (filters.sourceLanguage !== 'all') {
    conditions.push('source_language = ?');
    bindings.push(filters.sourceLanguage);
  }
  const playlist = playlists.find(item => item.id === filters.playlist);
  if (filters.audioOnly || playlist) {
    // Match poemRecording(card, card.language) before counting themes, paging and building the queue.
    const lang = filters.language;
    const primary = "CASE WHEN source_language='ro' THEN audio_ro_id ELSE audio_en_id END";
    const selected = `CASE WHEN ${locale}='${lang}' THEN ${audioField(lang)} ELSE ${primary} END`;
    const playable = isExtraLanguage(lang) ? `coalesce(nullif(${selected}, ''), ${primary})` : selected;
    conditions.push(`${playable} <> ''`);
  }
  if (playlist) {
    conditions.push(
      `id IN (SELECT poem_id FROM poem_search WHERE ${playlist.stems.map(() => "instr(theme||' '||title||' '||content,?)>0").join(' OR ')})`,
    );
    bindings.push(...playlist.stems);
  }
  const scope = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const key = display('theme', 'poem_search');
  const themes = await db
    .prepare(
      `SELECT ${key} AS key, MIN(${display('theme')}) AS label, COUNT(*) AS count
    FROM poems JOIN poem_search ON poem_search.poem_id = poems.id ${scope}
    GROUP BY ${key} HAVING ${key} <> '' ORDER BY count DESC, label COLLATE NOCASE`,
    )
    .bind(...bindings)
    .all<PoemCollection['themes'][number]>();
  if (filters.topic) {
    conditions.push(`id IN (SELECT poem_id FROM poem_search WHERE poem_id = poems.id AND ${key} = ?)`);
    bindings.push(filters.topic);
  } else if (filters.theme) {
    const search = searchPredicate(
      'poem_search',
      ['theme', 'translated_theme', ...EXTRA_LANGUAGES.map(language => `${language}_theme`)],
      filters.theme,
    );
    conditions.push(`id IN (SELECT poem_id FROM poem_search WHERE ${search.sql})`);
    bindings.push(...search.bindings);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  // The navigation queue carries only IDs. Use one order for paging, bookmarks and playback.
  const order = 'created_at ASC,id ASC';
  const sequence = where
    ? (
        await db
          .prepare(`SELECT id FROM poems ${where} ORDER BY ${order}`)
          .bind(...bindings)
          .all<{ id: string }>()
      ).results.map(r => r.id)
    : undefined;
  const total =
    sequence?.length ?? (await db.prepare('SELECT COUNT(*) AS total FROM poems').first<{ total: number }>())!.total;
  const pages = Math.max(1, Math.ceil(total / POEM_PAGE_SIZE));
  let page = Math.min(requestedPage, pages);
  if (pages > 1 && typeof params.poem === 'string' && params.poem) {
    const position = sequence
      ? sequence.indexOf(params.poem) + 1
      : (
          await db
            .prepare(
              'SELECT position FROM (SELECT id,row_number() OVER (ORDER BY created_at,id) AS position FROM poems) WHERE id=?',
            )
            .bind(params.poem)
            .first<{ position: number }>()
        )?.position;
    if (position) page = Math.ceil(position / POEM_PAGE_SIZE);
  }
  // Return the complete reading text only for the selected language and page.
  const rows = await db
    .prepare(
      `SELECT id, poems.title AS source_title, author, source_language, ${AUDIO_FIELDS.join(', ')},
    ${display('title')} AS title, ${display('theme')} AS theme,
    ${display('content')} AS content,
    ${locale} AS language,
    ${available} AS has_translation,
    (SELECT COUNT(*) FROM poem_comments WHERE poem_id = poems.id AND status = 'approved') AS comment_count
    FROM poems ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
    .bind(...bindings, POEM_PAGE_SIZE, (page - 1) * POEM_PAGE_SIZE)
    .all<Omit<PoemCard, 'has_translation' | 'path'> & { has_translation: number; source_title: string }>();
  const poems: PoemCard[] = rows.results.map(({ source_title, ...row }) => ({
    ...row,
    path: poemPath({ id: row.id, title: source_title }),
    has_translation: Boolean(row.has_translation),
  }));
  if (filters.q) await translatedHits(db, poems, filters.q);
  return { poems, sequence, filters, themes: themes.results, total, page, pages };
}

// A small navigation index. Full poem texts remain paged, including on mobile.
export async function discovery(db: Database, collection: PoemCollection): Promise<Discovery> {
  const { filters, total } = collection;
  const { display, locale } = poemColumns(filters.language);
  const rows = await db
    .prepare(
      `SELECT id, title AS original, ${display('title')} AS title,${display('theme')} AS theme, ${locale} AS language,source_language,${AUDIO_FIELDS.join(',')} FROM poems ORDER BY created_at,id`,
    )
    .all<
      Pick<PoemCard, 'id' | 'language' | 'title' | 'theme' | 'source_language' | AudioField> & { original: string }
    >();
  const titles = rows.results.map(row => ({
    id: row.id,
    title: row.title,
    language: row.language,
    path: poemPath({ id: row.id, title: row.original }),
    hasAudio: !!poemRecording(row, row.language).id,
  }));
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date());
  const daily = titles[Math.floor(Date.parse(day) / 86400000) % titles.length];
  const related: Discovery['related'] = [];
  const q = foldSearch(filters.q);
  if (!q) return { titles, daily, related };
  if ('dan enache'.includes(q)) related.push({ title: 'Dan Enache', path: '/autor', kind: 'author' });
  for (const kind of ['video', 'book'] as const) {
    const items = await db
      .prepare(
        `SELECT id,title,description,author FROM ${kind === 'book' ? 'books' : 'videos'} ORDER BY created_at DESC`,
      )
      .all<{ id: string; title: string; description: string; author: string }>();
    for (const item of items.results) {
      if (
        foldSearch(
          [item.title, item.author, item.description, catalogSummary(item, filters.language)].join('\n'),
        ).includes(q)
      )
        related.push({ kind, title: item.title, path: (kind === 'book' ? '/carti/' : '/video/') + item.id });
    }
  }
  const suggestion = total
    ? undefined
    : suggestWord(
        q,
        rows.results.flatMap(item => (item.title + ' ' + item.theme).split(/[^\p{L}]+/u)),
      );
  return { titles, daily, related, suggestion };
}
