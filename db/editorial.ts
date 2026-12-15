import { mediaFields } from '../lib/poem-recovery';
import { AppError } from '../lib/access';
import { validImageId } from './images';
import { validateId, validateRevision, type Database } from './poems';
import type { ContentKind, EditorSnapshot } from '../lib/editorial';
import { parseTranslationProvenance } from '../lib/translation-provenance';
import { MAX_PURCHASE_URL } from '../lib/book-types';
import { isSiteLanguage } from '../lib/site-language';
export function contentKind(value: unknown): asserts value is ContentKind {
  if (value !== 'poem' && value !== 'video' && value !== 'book') throw new AppError(400, 'Categoria este nevalidă.');
}
function currentVideoThemes(value: string | null | undefined) {
  try {
    const themes: unknown = JSON.parse(value || '[]');
    return Array.isArray(themes) ? themes.filter((theme): theme is string => typeof theme === 'string').join(', ') : '';
  } catch {
    return '';
  }
}
export function draftSnapshot(kind: ContentKind, value: unknown): EditorSnapshot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Schița lipsește.');
  const data = { ...(value as Record<string, unknown>) };
  if (kind === 'video' && Array.isArray(data.themes)) {
    if (data.themes.length > 8 || data.themes.some(theme => typeof theme !== 'string' || theme.trim().length > 48))
      throw new AppError(400, 'Temele schiței video sunt nevalide.');
    data.themes = data.themes.join(', ');
  }
  validateId(data.id);
  validateRevision(data.revision);
  if (kind !== 'poem' && !validImageId(data.id)) throw new AppError(400, 'Identificator nevalid.');
  if (typeof data.isNew !== 'boolean') throw new AppError(400, 'Starea schiței este nevalidă.');
  const result: EditorSnapshot = { id: data.id, title: '', revision: data.revision, isNew: data.isNew };
  const limits =
    kind === 'poem'
      ? {
          title: 180,
          author: 120,
          theme: 80,
          content: 30000,
          translated_title: 180,
          translated_theme: 80,
          translated_content: 30000,
          fr_title: 180,
          fr_theme: 80,
          fr_content: 30000,
          de_title: 180,
          de_theme: 80,
          de_content: 30000,
          es_title: 180,
          es_theme: 80,
          es_content: 30000,
          it_title: 180,
          it_theme: 80,
          it_content: 30000,
        }
      : kind === 'video'
        ? {
            title: 180,
            author: 120,
            description: 5000,
            content_language: 8,
            audio_language: 8,
            themes: 500,
            subtitle_language: 8,
            subtitle_text: 60000,
          }
        : { title: 180, author: 120, description: 5000 };
  for (const [key, limit] of Object.entries(limits)) {
    if (data[key] !== undefined && data[key] !== null && (typeof data[key] !== 'string' || data[key].length > limit))
      throw new AppError(400, 'Un câmp al schiței depășește limita sau este nevalid.');
    result[key] = data[key] ?? '';
  }
  for (const field of kind === 'poem'
    ? mediaFields
    : kind === 'book'
      ? ['file_id', 'image_id', 'image_2_id']
      : ['file_id']) {
    if (data[field] && !validImageId(data[field])) throw new AppError(400, 'Fișierul schiței este nevalid.');
    result[field] = data[field] || (field === 'file_id' ? '' : null);
  }
  if (kind === 'poem') {
    if (data.source_language !== 'ro' && data.source_language !== 'en-US')
      throw new AppError(400, 'Limba schiței este nevalidă.');
    result.source_language = data.source_language;
  }
  if (kind === 'poem') {
    const provenance = parseTranslationProvenance(data.translation_provenance);
    if (data.translation_provenance != null && !provenance)
      throw new AppError(400, 'Asocierea traducerii este nevalidă.');
    result.translation_provenance = provenance;
    for (const language of ['fr', 'de', 'es', 'it'] as const) {
      const key = `${language}_provenance`;
      const version = parseTranslationProvenance(data[key]);
      if (data[key] != null && !version) throw new AppError(400, 'Asocierea unei versiuni traduse este nevalidă.');
      result[key] = version;
    }
  }
  if (kind === 'video') {
    for (const field of ['content_language', 'audio_language', 'subtitle_language']) {
      const language = result[field];
      if (!language) result[field] = 'ro';
      else if (typeof language !== 'string' || !isSiteLanguage(language))
        throw new AppError(400, 'Limba din schița video este nevalidă.');
    }
  }
  result.pendingFiles = data.pendingFiles === true;
  if (kind === 'poem' && data.pendingPoemFiles !== undefined) {
    const fields = data.pendingPoemFiles;
    if (!Array.isArray(fields) || fields.some(field => !mediaFields.includes(field)))
      throw new AppError(400, 'Lista fișierelor în așteptare este nevalidă.');
    if (fields.length) {
      result.pendingPoemFiles = mediaFields.filter(field => fields.includes(field));
      result.pendingFiles = true;
    }
  }
  if (kind === 'book') {
    for (const field of ['purchase_url_1', 'purchase_url_2']) {
      if (data[field] != null && (typeof data[field] !== 'string' || data[field].length > MAX_PURCHASE_URL))
        throw new AppError(400, 'Linkul de achiziție al schiței este nevalid sau prea lung.');
      result[field] = data[field] ?? '';
    }
    // Drafts keep the price as typed; it is checked when the book is saved.
    for (const field of ['price_1', 'price_2']) {
      if (data[field] != null && (typeof data[field] !== 'string' || data[field].length > 32))
        throw new AppError(400, 'Prețul din schiță este nevalid sau prea lung.');
      result[field] = data[field] ?? '';
    }
    result.pendingBookFile = data.pendingBookFile === true;
    result.pendingCover = data.pendingCover === true;
    result.pendingCover2 = data.pendingCover2 === true;
    result.pendingFiles = result.pendingFiles || result.pendingBookFile || result.pendingCover || result.pendingCover2;
  }
  return result;
}
export async function saveDraft(db: Database, kind: ContentKind, id: unknown, value: unknown) {
  if (!validImageId(id)) throw new AppError(400, 'Identificator de schiță nevalid.');
  const data = draftSnapshot(kind, value),
    snapshot = JSON.stringify(data);
  await db
    .prepare(
      'INSERT INTO content_drafts (id, kind, entity_id, title, snapshot, created_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING',
    )
    .bind(id, kind, data.id, data.title, snapshot, Date.now())
    .run();
  const saved = await db
    .prepare('SELECT kind, snapshot FROM content_drafts WHERE id=?')
    .bind(id)
    .first<{ kind: string; snapshot: string }>();
  if (!saved || saved.kind !== kind || saved.snapshot !== snapshot)
    throw new AppError(409, 'Această schiță a fost salvată cu alte date. Reîncarcă lista.');
  return { id };
}
export async function recoveryList(db: Database, kind: ContentKind, source: string, offset: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) throw new AppError(400, 'Pagina este nevalidă.');
  if (source !== 'drafts' && source !== 'history') throw new AppError(400, 'Lista este nevalidă.');
  const sql =
    source === 'drafts'
      ? 'SELECT id, entity_id, title, created_at FROM content_drafts WHERE kind=? ORDER BY created_at DESC,id DESC LIMIT 21 OFFSET ?'
      : 'SELECT id, entity_id, title, revision, event, recorded_at FROM content_history WHERE kind=? ORDER BY id DESC LIMIT 21 OFFSET ?';
  const rows = (await db.prepare(sql).bind(kind, offset).all()).results;
  return { entries: rows.slice(0, 20), hasMore: rows.length > 20 };
}
export async function recoveryItem(db: Database, kind: ContentKind, source: string, id: string) {
  if (source !== 'drafts' && source !== 'history') throw new AppError(400, 'Lista este nevalidă.');
  if (source === 'drafts' ? !validImageId(id) : !/^[1-9][0-9]{0,14}$/.test(id))
    throw new AppError(400, 'Identificator nevalid.');
  const table = source === 'drafts' ? 'content_drafts' : 'content_history';
  const row = await db
    .prepare(`SELECT snapshot, entity_id FROM ${table} WHERE id=? AND kind=?`)
    .bind(id, kind)
    .first<{ snapshot: string; entity_id: string }>();
  if (!row) throw new AppError(404, 'Versiunea nu mai există.');
  let current: { revision: number } | null;
  let currentVideo: { revision: number; themes: string; content_language: string; audio_language: string } | null =
    null;
  if (kind === 'video') {
    currentVideo = await db
      .prepare('SELECT revision, themes, content_language, audio_language FROM videos WHERE id=?')
      .bind(row.entity_id)
      .first<{ revision: number; themes: string; content_language: string; audio_language: string }>();
    current = currentVideo;
  } else {
    current = await db
      .prepare(`SELECT revision FROM ${kind === 'poem' ? 'poems' : 'books'} WHERE id=?`)
      .bind(row.entity_id)
      .first<{ revision: number }>();
  }
  const saved = JSON.parse(row.snapshot);
  return {
    snapshot: {
      ...saved,
      ...(kind === 'video'
        ? {
            themes: Array.isArray(saved.themes)
              ? saved.themes.filter((theme: unknown): theme is string => typeof theme === 'string').join(', ')
              : typeof saved.themes === 'string'
                ? saved.themes
                : currentVideoThemes(currentVideo?.themes),
            content_language: saved.content_language ?? currentVideo?.content_language ?? 'ro',
            audio_language: saved.audio_language ?? currentVideo?.audio_language ?? 'ro',
          }
        : {}),
      ...(kind === 'poem' ? { baseRevision: saved.revision, wasNew: saved.isNew === true } : {}),
      id: !current && row.entity_id.startsWith('original-') ? crypto.randomUUID() : row.entity_id,
      revision: current?.revision ?? 1,
      isNew: !current,
    } as EditorSnapshot,
  };
}

export async function poemRevision(db: Database, id: string, revision: number) {
  validateId(id);
  validateRevision(revision);
  const row = await db
    .prepare(
      "SELECT snapshot FROM content_history WHERE kind='poem' AND entity_id=? AND revision=? AND event <> 'deleted' ORDER BY id DESC LIMIT 1",
    )
    .bind(id, revision)
    .first<{ snapshot: string }>();
  return { base: row ? JSON.parse(row.snapshot) : null };
}
