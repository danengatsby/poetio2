import {
  EXTRA_LANGUAGES,
  type ExtraLanguage,
  type Poem,
  type PoemInput,
  type PoemWithCommentCount,
} from '../lib/poem-types';
import { AppError } from '../lib/access';
import { writeIndexedPoem } from './poem-search-index';
import { seedPoems } from './seed-poems';
import { requireAvailableImage, validImageId } from './images';
import { languageBackfill } from './language-backfill';
import { requireAvailableAudio, validAudioId } from './audio';
import { AUDIO_FIELDS } from '../lib/poem-audio';
import { parsePoemRef, poemPath } from '../lib/poem-path';
import { parseTranslationProvenance, keepsLegacyTranslation, translationStatus } from '../lib/translation-provenance';
import type { MediaValidator } from './media-validation';

type VersionProvenance = `${ExtraLanguage}_provenance`;
export type StoredPoem = Omit<Poem, 'translation_provenance' | VersionProvenance> & {
  translation_provenance: string | null;
} & Partial<Record<VersionProvenance, string | null>>;
/** The language names used in error messages. */
const LANGUAGE_NAME: Record<ExtraLanguage, string> = {
  fr: 'franceză',
  de: 'germană',
  es: 'spaniolă',
  it: 'italiană',
};
function parseStored(value: string | null | undefined) {
  try {
    return parseTranslationProvenance(JSON.parse(value || 'null'));
  } catch {
    /* Older or damaged provenance requires review. */
    return null;
  }
}
export function readPoem<T extends StoredPoem>(
  row: T,
): Omit<T, 'translation_provenance' | VersionProvenance> & Pick<Poem, 'translation_provenance' | VersionProvenance> {
  return {
    ...row,
    translation_provenance: parseStored(row.translation_provenance),
    fr_provenance: parseStored(row.fr_provenance),
    de_provenance: parseStored(row.de_provenance),
    es_provenance: parseStored(row.es_provenance),
    it_provenance: parseStored(row.it_provenance),
  };
}
const storedProvenance = (poem: PoemInput) =>
  poem.translation_provenance ? JSON.stringify(poem.translation_provenance) : null;
const storedVersion = (poem: PoemInput, language: ExtraLanguage) => {
  const provenance = poem[`${language}_provenance`];
  return provenance ? JSON.stringify(provenance) : null;
};
/** The columns of every language's own version, in the order of their values below. */
const VERSION_COLUMNS = EXTRA_LANGUAGES.flatMap(language =>
  ['title', 'theme', 'content', 'provenance'].map(field => `${language}_${field}`),
);
const VERSION_FIELDS = EXTRA_LANGUAGES.flatMap(language => [
  `${language}_title` as const,
  `${language}_theme` as const,
  `${language}_content` as const,
]);

/** A language's own version (French, German) must be checked against the current original, like the translation. */
async function requireCurrentVersions(input: PoemInput) {
  let result = input;
  for (const language of EXTRA_LANGUAGES) {
    const status = await translationStatus(result, language);
    if (status === 'missing')
      result = {
        ...result,
        [`${language}_title`]: null,
        [`${language}_theme`]: null,
        [`${language}_content`]: null,
        [`${language}_provenance`]: null,
      };
    else if (status !== 'ready')
      throw new AppError(
        409,
        status === 'incomplete'
          ? `Completează atât titlul, cât și textul în ${LANGUAGE_NAME[language]}, sau lasă ambele câmpuri goale.`
          : `Versiunea în ${LANGUAGE_NAME[language]} nu este verificată pentru originalul actual. Confirmă revizuirea sau salveaz-o goală.`,
      );
  }
  return result;
}

async function requireCurrentTranslation(input: PoemInput, current?: Poem) {
  const status = await translationStatus(input);
  if (status === 'missing') return { ...input, translation_provenance: null };
  if (status === 'ready') return input;
  // Keep existing, untracked translations readable and allow older clients to
  // change shared metadata. Never attach them to a new original or new text.
  if (status === 'unreviewed' && keepsLegacyTranslation(input, current))
    return { ...input, translation_provenance: null };
  throw new AppError(
    409,
    'Traducerea nu este verificată pentru originalul actual. Regenereaz-o, confirmă revizuirea manuală sau salvează fără traducere.',
  );
}

export type Statement = {
  bind(...args: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
};
export type Database = {
  prepare(sql: string): Statement;
  changeStamp(): string;
  batch(statements: Statement[], expectedStamp?: string): Promise<unknown>;
};

export async function ensureInitialPoems(db: Database) {
  const marker = await db.prepare('SELECT value FROM collection_meta WHERE key = ?').bind('initial_poems_v1').first();
  if (marker) return;
  // One atomic batch also protects against concurrent first requests. The marker
  // persists after deleting poems, so deleted examples are never recreated.
  const statements = seedPoems.map(poem =>
    db
      .prepare(
        `INSERT INTO poems (id, title, author, theme, content, source_language, revision, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, 'en-US', 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM collection_meta WHERE key = ?)
    ON CONFLICT(id) DO NOTHING`,
      )
      .bind(
        poem.id,
        poem.title,
        poem.author,
        poem.theme,
        poem.content,
        poem.created_at,
        poem.created_at,
        'initial_poems_v1',
      ),
  );
  statements.push(
    db
      .prepare('INSERT INTO collection_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING')
      .bind('initial_poems_v1', 'complete'),
  );
  await db.batch(statements);
}

export async function ensureLanguageVariants(db: Database) {
  if (await db.prepare('SELECT value FROM collection_meta WHERE key = ?').bind('poem_languages_v1').first()) return;
  const statements = languageBackfill.map(poem =>
    db
      .prepare(
        `UPDATE poems
    SET source_language = ?, translated_title = ?, translated_theme = ?, translated_content = ?, revision = revision + 1, updated_at = ?
    WHERE id = ? AND title = ? AND theme = ? AND content = ? AND translated_title IS NULL AND translated_content IS NULL
    AND NOT EXISTS (SELECT 1 FROM collection_meta WHERE key = ?)`,
      )
      .bind(
        poem.sourceLanguage,
        poem.title,
        poem.theme,
        poem.content,
        Date.now(),
        poem.id,
        poem.expectedTitle,
        poem.expectedTheme,
        poem.expectedContent,
        'poem_languages_v1',
      ),
  );
  statements.push(
    db
      .prepare('INSERT INTO collection_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO NOTHING')
      .bind('poem_languages_v1', 'complete'),
  );
  await db.batch(statements);
}

export async function listPoems(db: Database): Promise<PoemWithCommentCount[]> {
  await ensureInitialPoems(db);
  await ensureLanguageVariants(db);
  return (
    await db
      .prepare(
        `SELECT poems.*, (SELECT COUNT(*) FROM poem_comments WHERE poem_id = poems.id AND status = 'approved') AS comment_count
    FROM poems ORDER BY created_at ASC, id ASC`,
      )
      .all<StoredPoem & { comment_count: number }>()
  ).results.map(readPoem);
}

export function validateInput(value: unknown): PoemInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Datele poemului lipsesc.');
  const obj = value as Record<string, unknown>;
  const read = (key: string, label: string, max: number, required: boolean) => {
    if (typeof obj[key] !== 'string') throw new AppError(400, `${label}: valoare nevalidă.`);
    const text = key === 'content' ? obj[key].replace(/\r\n?/g, '\n') : obj[key].trim();
    if (required && !text.trim()) throw new AppError(400, `Completează câmpul „${label}”.`);
    if (text.length > max) throw new AppError(400, `${label}: maximum ${max} de caractere.`);
    return text;
  };
  const input: PoemInput = {
    title: read('title', 'Titlu', 180, true),
    author: read('author', 'Autor', 120, true),
    theme: read('theme', 'Temă', 80, false),
    content: read('content', 'Textul poemului', 30000, true),
  };
  if (obj.image_id !== undefined) {
    if (obj.image_id !== null && !validImageId(obj.image_id))
      throw new AppError(400, 'Imaginea selectată este nevalidă.');
    input.image_id = obj.image_id as string | null;
  }
  for (const field of AUDIO_FIELDS) {
    if (obj[field] === undefined) continue;
    if (obj[field] !== null && !validAudioId(obj[field]))
      throw new AppError(400, 'Înregistrarea selectată este nevalidă.');
    input[field] = obj[field] as string | null;
  }
  if (obj.source_language !== undefined) {
    if (obj.source_language !== 'ro' && obj.source_language !== 'en-US')
      throw new AppError(400, 'Alege Română sau English (US) pentru limba originalului.');
    input.source_language = obj.source_language;
  }
  const translatedKeys = ['translated_title', 'translated_theme', 'translated_content'] as const;
  if (translatedKeys.some(key => obj[key] !== undefined)) {
    for (const key of translatedKeys) {
      if (obj[key] !== null && typeof obj[key] !== 'string')
        throw new AppError(400, 'Completează câmpurile traducerii sau lasă-le goale.');
      const value =
        typeof obj[key] === 'string'
          ? key === 'translated_content'
            ? obj[key].replace(/\r\n?/g, '\n')
            : obj[key].trim()
          : '';
      const max = key === 'translated_content' ? 30000 : key === 'translated_title' ? 180 : 80;
      if (value.length > max) throw new AppError(400, `Câmpul traducerii depășește limita de ${max} de caractere.`);
      input[key] = value.trim() ? value : null;
    }
    if (Boolean(input.translated_title) !== Boolean(input.translated_content))
      throw new AppError(400, 'Completează atât titlul, cât și textul traducerii, sau lasă ambele câmpuri goale.');
    if (!input.translated_content) input.translated_theme = null;
  }
  if (obj.translation_provenance !== undefined) {
    input.translation_provenance = parseTranslationProvenance(obj.translation_provenance);
    if (obj.translation_provenance !== null && !input.translation_provenance)
      throw new AppError(400, 'Asocierea traducerii este nevalidă.');
  }
  for (const language of EXTRA_LANGUAGES) {
    const name = LANGUAGE_NAME[language];
    const [titleKey, themeKey, contentKey, provenanceKey] = [
      `${language}_title`,
      `${language}_theme`,
      `${language}_content`,
      `${language}_provenance`,
    ] as const;
    const keys = [titleKey, themeKey, contentKey];
    if (keys.some(key => obj[key] !== undefined)) {
      for (const key of keys) {
        if (obj[key] != null && typeof obj[key] !== 'string')
          throw new AppError(400, `Completează câmpurile în ${name} sau lasă-le goale.`);
        const value =
          typeof obj[key] === 'string' ? (key === contentKey ? obj[key].replace(/\r\n?/g, '\n') : obj[key].trim()) : '';
        const max = key === contentKey ? 30000 : key === titleKey ? 180 : 80;
        if (value.length > max) throw new AppError(400, `Câmpul în ${name} depășește limita de ${max} de caractere.`);
        input[key] = value.trim() ? value : null;
      }
      if (Boolean(input[titleKey]) !== Boolean(input[contentKey]))
        throw new AppError(400, `Completează atât titlul, cât și textul în ${name}, sau lasă ambele câmpuri goale.`);
      if (!input[contentKey]) input[themeKey] = null;
    }
    if (obj[provenanceKey] !== undefined) {
      input[provenanceKey] = parseTranslationProvenance(obj[provenanceKey]);
      if (obj[provenanceKey] !== null && !input[provenanceKey])
        throw new AppError(400, `Asocierea versiunii în ${name} este nevalidă.`);
    }
  }
  return input;
}

export function validateId(id: unknown): asserts id is string {
  if (
    typeof id !== 'string' ||
    !/^(?:original-[1-6]|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(id)
  )
    throw new AppError(400, 'Identificatorul poemului este nevalid.');
}

export function validateRevision(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new AppError(400, 'Versiunea poemului este nevalidă.');
}

export async function getPoem(db: Database, id: string) {
  const row = await db.prepare('SELECT * FROM poems WHERE id = ?').bind(id).first<StoredPoem>();
  return row ? readPoem(row) : null;
}

/**
 * The poem an address names (lib/poem-path.ts): a whole id, or the eight-character key at
 * the end of /poeme/<title>-<key>. Two poems sharing a key is improbable (one in four
 * billion per pair); then the one whose address matches exactly wins.
 */
export async function findPoemByRef(db: Database, ref: string) {
  const parsed = parsePoemRef(ref);
  if (!parsed) return null;
  if ('id' in parsed) return getPoem(db, parsed.id);
  const rows = (
    await db
      .prepare('SELECT * FROM poems WHERE substr(id, 1, 8) = ? ORDER BY created_at, id')
      .bind(parsed.prefix)
      .all<StoredPoem>()
  ).results.map(readPoem);
  return rows.find(poem => poemPath(poem) === '/poeme/' + ref) ?? rows[0] ?? null;
}

export async function createPoem(db: Database, id: string, input: PoemInput, validator?: MediaValidator) {
  validateId(id);
  if (id.startsWith('original-')) throw new AppError(400, 'Identificator rezervat.');
  input = await requireCurrentVersions(await requireCurrentTranslation(input));
  await ensureInitialPoems(db);
  await ensureLanguageVariants(db);
  await requireAvailableImage(db, input.image_id);
  for (const field of AUDIO_FIELDS) await requireAvailableAudio(db, input[field], validator);
  const now = Date.now();
  const insert = db
    .prepare(
      `INSERT INTO poems (id, title, author, theme, content, source_language, translated_title, translated_theme, translated_content, translation_provenance, ${VERSION_COLUMNS.join(', ')}, image_id, ${AUDIO_FIELDS.join(', ')}, revision, created_at, updated_at) VALUES (${Array(
        11 + VERSION_COLUMNS.length + AUDIO_FIELDS.length,
      )
        .fill('?')
        .join(', ')}, 1, ?, ?) ON CONFLICT(id) DO NOTHING`,
    )
    .bind(
      id,
      input.title,
      input.author,
      input.theme,
      input.content,
      input.source_language ?? 'ro',
      input.translated_title ?? null,
      input.translated_theme ?? null,
      input.translated_content ?? null,
      storedProvenance(input),
      ...EXTRA_LANGUAGES.flatMap(language => [
        input[`${language}_title`] ?? null,
        input[`${language}_theme`] ?? null,
        input[`${language}_content`] ?? null,
        storedVersion(input, language),
      ]),
      input.image_id ?? null,
      ...AUDIO_FIELDS.map(field => input[field] ?? null),
      now,
      now,
    );
  await writeIndexedPoem(db, insert, id, input);
  const poem = await getPoem(db, id);
  if (!poem) throw new Error('Inserted poem unavailable');
  if (
    storedProvenance(poem) !== storedProvenance(input) ||
    EXTRA_LANGUAGES.some(language => storedVersion(poem, language) !== storedVersion(input, language))
  )
    throw new AppError(409, 'Acest poem a fost deja salvat cu altă asociere a traducerii. Reîncarcă lista.');
  if (
    AUDIO_FIELDS.some(field => poem[field] !== (input[field] ?? null)) ||
    poem.title !== input.title ||
    poem.author !== input.author ||
    poem.theme !== input.theme ||
    poem.content !== input.content ||
    poem.image_id !== (input.image_id ?? null) ||
    poem.source_language !== (input.source_language ?? 'ro') ||
    poem.translated_title !== (input.translated_title ?? null) ||
    poem.translated_theme !== (input.translated_theme ?? null) ||
    poem.translated_content !== (input.translated_content ?? null) ||
    VERSION_FIELDS.some(field => (poem[field] ?? null) !== (input[field] ?? null))
  )
    throw new AppError(409, 'Acest poem a fost deja salvat cu alt conținut. Reîncarcă lista înainte de a continua.');
  return poem;
}

export async function updatePoem(
  db: Database,
  id: string,
  revision: number,
  input: PoemInput,
  validator?: MediaValidator,
) {
  validateId(id);
  validateRevision(revision);
  await ensureLanguageVariants(db);
  await requireAvailableImage(db, input.image_id);
  const current = await getPoem(db, id);
  if (!current) throw new AppError(404, 'Poemul a fost șters. Poți copia textul și crea un poem nou.');
  // Check retained recordings too: older clients may omit their fields, and
  // recovered drafts may reference uploads created before media validation.
  for (const field of AUDIO_FIELDS)
    await requireAvailableAudio(db, input[field] === undefined ? current[field] : input[field], validator);
  const language = input.source_language ?? current.source_language;
  const sourceChanged =
    input.title !== current.title ||
    input.theme !== current.theme ||
    input.content !== current.content ||
    language !== current.source_language;
  const translationsProvided = input.translated_content !== undefined;
  const translatedTitle = translationsProvided
    ? (input.translated_title ?? null)
    : sourceChanged
      ? null
      : current.translated_title;
  const translatedTheme = translationsProvided
    ? (input.translated_theme ?? null)
    : sourceChanged
      ? null
      : current.translated_theme;
  const translatedContent = translationsProvided
    ? (input.translated_content ?? null)
    : sourceChanged
      ? null
      : current.translated_content;
  const paired = await requireCurrentTranslation(
    {
      ...input,
      source_language: language,
      translated_title: translatedTitle,
      translated_theme: translatedTheme,
      translated_content: translatedContent,
      translation_provenance:
        input.translation_provenance === undefined ? current.translation_provenance : input.translation_provenance,
    },
    current,
  );
  const provenance = storedProvenance(paired);
  // Each language's own version follows the same rule: kept when an older client leaves it out,
  // dropped when the original changes without it.
  const kept: PoemInput = { ...paired };
  for (const language of EXTRA_LANGUAGES) {
    const provided = input[`${language}_content`] !== undefined;
    for (const field of [`${language}_title`, `${language}_theme`, `${language}_content`] as const)
      kept[field] = provided ? (input[field] ?? null) : sourceChanged ? null : (current[field] ?? null);
    const provenance = input[`${language}_provenance`];
    kept[`${language}_provenance`] =
      provenance === undefined ? (sourceChanged ? null : (current[`${language}_provenance`] ?? null)) : provenance;
  }
  const versions = await requireCurrentVersions(kept);
  const update = db
    .prepare(
      `UPDATE poems SET title = ?, author = ?, theme = ?, content = ?, source_language = ?, translated_title = ?, translated_theme = ?, translated_content = ?, translation_provenance = ?, ${VERSION_COLUMNS.map(column => column + ' = ?').join(', ')}, image_id = CASE WHEN ? = 1 THEN ? ELSE image_id END, ${AUDIO_FIELDS.map(field => `${field} = CASE WHEN ? = 1 THEN ? ELSE ${field} END`).join(', ')}, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?`,
    )
    .bind(
      input.title,
      input.author,
      input.theme,
      input.content,
      language,
      translatedTitle,
      translatedTheme,
      translatedContent,
      provenance,
      ...EXTRA_LANGUAGES.flatMap(language => [
        versions[`${language}_title`] ?? null,
        versions[`${language}_theme`] ?? null,
        versions[`${language}_content`] ?? null,
        storedVersion(versions, language),
      ]),
      input.image_id === undefined ? 0 : 1,
      input.image_id ?? null,
      ...AUDIO_FIELDS.flatMap(field => [input[field] === undefined ? 0 : 1, input[field] ?? null]),
      Date.now(),
      id,
      revision,
    );
  const result = await writeIndexedPoem(db, update, id, {
    ...input,
    translated_title: translatedTitle,
    translated_theme: translatedTheme,
    translated_content: translatedContent,
    ...Object.fromEntries(VERSION_FIELDS.map(field => [field, versions[field] ?? null])),
  });
  const poem = await getPoem(db, id);
  if (!poem) throw new AppError(404, 'Poemul a fost șters. Poți copia textul și crea un poem nou.');
  if (!result.meta.changes) {
    if (
      storedProvenance(poem) === provenance &&
      AUDIO_FIELDS.every(field => input[field] === undefined || poem[field] === input[field]) &&
      poem.revision === revision + 1 &&
      poem.title === input.title &&
      poem.author === input.author &&
      poem.theme === input.theme &&
      poem.content === input.content &&
      (input.image_id === undefined || poem.image_id === input.image_id) &&
      poem.source_language === language &&
      poem.translated_title === translatedTitle &&
      poem.translated_theme === translatedTheme &&
      poem.translated_content === translatedContent &&
      EXTRA_LANGUAGES.every(language => storedVersion(poem, language) === storedVersion(versions, language)) &&
      VERSION_FIELDS.every(field => (poem[field] ?? null) === (versions[field] ?? null))
    )
      return poem;
    throw new AppError(
      409,
      'Poemul a fost modificat în altă pagină. Copiază textul introdus, apoi reîncarcă lista înainte de a edita din nou.',
    );
  }
  return poem;
}

export async function deletePoem(db: Database, id: string, revision: number) {
  validateId(id);
  validateRevision(revision);
  const result = await db.prepare('DELETE FROM poems WHERE id = ? AND revision = ?').bind(id, revision).run();
  if (!result.meta.changes && (await getPoem(db, id)))
    throw new AppError(409, 'Poemul a fost modificat între timp. Reîncarcă lista și verifică-l înainte de ștergere.');
}
