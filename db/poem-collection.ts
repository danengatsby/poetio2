import { catalogSummary } from '../lib/catalog-summaries';
import { type Discovery, type TitleEntry, suggestWord, playlists } from '../lib/discovery';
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
import { poemImage } from '../lib/poem-images';
import { poemPath } from '../lib/poem-path';

/** SQL that is true when a version (translated, fr, de…) has both a title and a text. */
export const present = (prefix: string) =>
  `(length(trim(coalesce(${prefix}_title, ''))) > 0 AND length(trim(coalesce(${prefix}_content, ''), char(9)||char(10)||char(13)||' ')) > 0)`;

// Use the very same language set in the sitemap and when the reader switches poems.
export const versionColumns = `source_language, ${present('translated')} AS has_translated,
    ${EXTRA_LANGUAGES.map(language => `${present(language)} AS has_${language}`).join(', ')}`;
export type VersionFlags = { source_language: Poem['source_language'] } & Record<
  'has_translated' | `has_${(typeof EXTRA_LANGUAGES)[number]}`,
  number
>;
export function availableLanguages(row: VersionFlags) {
  return SITE_LANGUAGES.filter(language =>
    isExtraLanguage(language)
      ? Boolean(row[`has_${language}`])
      : language === row.source_language || Boolean(row.has_translated),
  );
}

export async function poemCount(db: Database) {
  return (await db.prepare('SELECT COUNT(*) AS total FROM poems').first<{ total: number }>())!.total;
}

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
  // Filter before LIMIT so older translations are still discoverable even if
  // the newest fifty poems only have their original text.
  const { display, locale } = poemColumns(language);
  const rows = await db
    .prepare(
      `SELECT id,poems.title AS source_title,author,created_at,updated_at,${locale} AS language,${display('title')} AS title,${display('theme')} AS theme,${display('content')} AS content FROM poems WHERE ${locale} = ? ORDER BY created_at DESC,id ASC LIMIT 50`,
    )
    .bind(language)
    .all<{
      id: string;
      source_title: string;
      language: SiteLanguage;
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

function playableAudio(lang: SiteLanguage, locale: string) {
  const primary = "CASE WHEN source_language='ro' THEN audio_ro_id ELSE audio_en_id END";
  const selected = `CASE WHEN ${locale}='${lang}' THEN ${audioField(lang)} ELSE ${primary} END`;
  return isExtraLanguage(lang) ? `coalesce(nullif(${selected}, ''), ${primary})` : selected;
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
    const playable = playableAudio(filters.language, locale);
    conditions.push(`${playable} <> ''`);
  }
  if (playlist) {
    // Listen by the original work's subject, even when playing a translation.
    const text = "theme||' '||title||' '||content";
    conditions.push(
      `id IN (SELECT poem_id FROM poem_search WHERE ${playlist.stems.map(() => `instr(${text},?)>0`).join(' OR ')})`,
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
  const total = sequence?.length ?? (await poemCount(db));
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
      `SELECT id, poems.title AS source_title, author, ${versionColumns}, ${AUDIO_FIELDS.join(', ')},
    ${display('title')} AS title, ${display('theme')} AS theme,
    ${display('content')} AS content,
    ${locale} AS language,
    ${available} AS has_translation,
    (SELECT COUNT(*) FROM poem_comments WHERE poem_id = poems.id AND status = 'approved') AS comment_count
    FROM poems ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    )
    .bind(...bindings, POEM_PAGE_SIZE, (page - 1) * POEM_PAGE_SIZE)
    .all<
      Omit<PoemCard, 'has_translation' | 'path' | 'languages'> &
        VersionFlags & { has_translation: number; source_title: string }
    >();
  const poems: PoemCard[] = rows.results.map(
    ({ source_title, has_translated, has_fr, has_de, has_es, has_it, ...row }) => ({
      ...row,
      languages: availableLanguages({
        source_language: row.source_language,
        has_translated,
        has_fr,
        has_de,
        has_es,
        has_it,
      }),
      path: poemPath({ id: row.id, title: source_title }),
      has_translation: Boolean(row.has_translation),
    }),
  );
  if (filters.q) await translatedHits(db, poems, filters.q);
  return { poems, sequence, filters, themes: themes.results, total, page, pages };
}

type TitleRow = Pick<PoemCard, 'id' | 'language' | 'title' | 'source_language' | AudioField> & { original: string };
function titleFields(language: SiteLanguage) {
  const { display, locale } = poemColumns(language);
  return `poems.id, poems.title AS original, ${display('title')} AS title, ${locale} AS language,source_language,${AUDIO_FIELDS.join(',')}`;
}
function entry(row: TitleRow): TitleEntry {
  return {
    id: row.id,
    title: row.title,
    language: row.language,
    path: poemPath({ id: row.id, title: row.original }),
    hasAudio: !!poemRecording(row, row.language).id,
  };
}

// The public directory is loaded only while its dialog is open.
export async function titlePage(db: Database, language: SiteLanguage, offset: number, query: string, ids?: string[]) {
  const { display } = poemColumns(language);
  const text = foldSearch(query.trim());
  const conditions: string[] = [];
  const bindings: string[] = [];
  if (text) {
    conditions.push(`instr(${display('title', 'poem_search')},?)>0`);
    bindings.push(text);
  }
  if (ids) {
    conditions.push('poems.id IN (SELECT value FROM json_each(?))');
    bindings.push(JSON.stringify(ids));
  }
  const { results } = await db
    .prepare(
      `SELECT ${titleFields(language)} FROM poems
   ${text ? 'JOIN poem_search ON poem_search.poem_id=poems.id' : ''}
   ${conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''}
   ORDER BY created_at,poems.id LIMIT 51 OFFSET ?`,
    )
    .bind(...bindings, offset)
    .all<TitleRow>();
  return { titles: results.slice(0, 50).map(entry), more: results.length > 50 };
}

// For each page only the two boundary titles and the next playable title cross the wire.
export async function discovery(db: Database, collection: PoemCollection): Promise<Discovery> {
  const { filters, total, page, poems, sequence } = collection;
  const { display, locale } = poemColumns(filters.language);
  const titleCount = (await db.prepare('SELECT count(*) AS n FROM poems').first<{ n: number }>())!.n;
  const fields = titleFields(filters.language);
  const at = async (index: number, filtered: boolean) => {
    if (index < 0 || index >= (filtered ? total : titleCount)) return;
    const id = filtered ? sequence?.[index] : undefined;
    const row = await db
      .prepare(`SELECT ${fields} FROM poems ${id ? 'WHERE id=?' : 'ORDER BY created_at,id LIMIT 1 OFFSET ?'}`)
      .bind(id ?? index)
      .first<TitleRow>();
    return row ? entry(row) : undefined;
  };
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date());
  const daily = titleCount ? await at(Math.floor(Date.parse(day) / 86400000) % titleCount, false) : undefined;
  const first = (page - 1) * POEM_PAGE_SIZE;
  const previous = await at(first - 1, true);
  const next = await at(first + poems.length, true);
  let nextAudio = next?.hasAudio ? next : undefined;
  if (next && !nextAudio && poems.length) {
    const row = await db
      .prepare(
        `SELECT ${fields} FROM poems
      WHERE (created_at,id)>(SELECT created_at,id FROM poems WHERE id=?)
      AND (${playableAudio(filters.language, locale)})<>''
      ${sequence ? 'AND id IN (SELECT value FROM json_each(?))' : ''}
      ORDER BY created_at,id LIMIT 1`,
      )
      .bind(poems.at(-1)!.id, ...(sequence ? [JSON.stringify(sequence)] : []))
      .first<TitleRow>();
    if (row) nextAudio = entry(row);
  }
  const covers = await db
    .prepare('SELECT id,image_id FROM poems WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify(poems.map(p => p.id)))
    .all<{ id: string; image_id: string | null }>();
  const images = Object.fromEntries(covers.results.map(p => [p.id, poemImage(p) + (p.image_id ? '?w=1280' : '')]));
  const nav = { titleCount, daily, previous, next, nextAudio, images };
  const related: Discovery['related'] = [];
  const q = foldSearch(filters.q);
  if (!q) return { ...nav, related };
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
  let suggestion: string | undefined;
  if (!total && /^\p{L}{4,32}$/u.test(q)) {
    const words = await db
      .prepare(`SELECT ${display('title')} AS title,${display('theme')} AS theme FROM poems`)
      .all<{ title: string; theme: string }>();
    suggestion = suggestWord(
      q,
      words.results.flatMap(item => (item.title + ' ' + item.theme).split(/[^\p{L}]+/u)),
    );
  }
  return { ...nav, related, suggestion };
}
