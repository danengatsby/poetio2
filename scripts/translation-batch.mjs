// Plan without API calls. Only --drafts N may contact the provider or write private drafts.
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';

const languages = ['fr', 'de', 'es', 'it'];
const unsaved = "NOT EXISTS (SELECT 1 FROM content_drafts WHERE kind='poem' AND entity_id=poems.id)";
function missing(row) {
  // Leave incomplete or edited translations to the editor, including a theme alone.
  return languages.filter(lang =>
    ['title', 'theme', 'content', 'provenance'].every(field => !row[lang + '_' + field]?.trim()),
  );
}

export function plan(db) {
  const byLanguage = { fr: 0, de: 0, es: 0, it: 0 };
  const candidates = [];
  let characters = 0,
    requests = 0,
    skippedDrafts = 0;
  for (const row of db.prepare(`SELECT *, ${unsaved} AS available FROM poems ORDER BY created_at DESC,id`).iterate()) {
    const targets = missing(row);
    if (!targets.length) continue;
    if (!row.available) {
      skippedDrafts++;
      continue;
    }
    characters += Array.from(row.title + row.theme + row.content).length * targets.length;
    requests += targets.length;
    for (const target of targets) byLanguage[target]++;
    candidates.push({ id: row.id, revision: row.revision });
  }
  return { candidates, summary: { poems: candidates.length, requests, characters, byLanguage, skippedDrafts } };
}

export async function generateDrafts(db, candidates, limit, translate, snapshot, readPoem) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw Error('Choose a batch of 1–25 poems.');
  const find = db.prepare(`SELECT * FROM poems WHERE id=? AND revision=? AND ${unsaved}`);
  const save = db.prepare(`INSERT INTO content_drafts(id,kind,entity_id,title,snapshot,created_at)
    SELECT ?, 'poem',id,title,?,? FROM poems WHERE id=? AND revision=? AND ${unsaved}`);
  const result = { created: 0, skipped: 0, failed: 0, versions: 0 };
  for (const { id, revision } of candidates.slice(0, limit)) {
    const row = find.get(id, revision);
    if (!row || !missing(row).length) {
      result.skipped++;
      continue;
    }
    const targets = missing(row);
    const poem = readPoem(row);
    // Stop on provider failure. Never retry a whole queue with invalid credentials.
    const { translation, failed } = await translate(poem, targets);
    result.failed += failed.length;
    const draft = snapshot('poem', { ...poem, ...translation, isNew: false });
    // A concurrent edit or new draft while the model was running wins.
    if (save.run(randomUUID(), JSON.stringify(draft), Date.now(), id, revision).changes) {
      result.created++;
      result.versions += targets.length - failed.length;
    } else result.skipped++;
  }
  return result;
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { drafts: { type: 'string' } } });
  if (positionals.length !== 1) throw Error('Usage: node scripts/translation-batch.mjs <database> [--drafts 1..25]');
  if (!existsSync(positionals[0])) throw Error('Missing database.');
  const write = values.drafts !== undefined;
  const db = new DatabaseSync(positionals[0], { readOnly: !write });
  try {
    db.exec('PRAGMA busy_timeout=5000');
    const { candidates, summary } = plan(db);
    console.log(JSON.stringify(summary));
    if (!write) return;
    const { tsImport } = await import('tsx/esm/api');
    const { translatePoem } = await tsImport('../lib/translate-poem.ts', import.meta.url);
    const { draftSnapshot } = await tsImport('../db/editorial.ts', import.meta.url);
    const { readPoem } = await tsImport('../db/poems.ts', import.meta.url);
    const result = await generateDrafts(
      db,
      candidates,
      Number(values.drafts),
      (poem, targets) => translatePoem(poem, process.env, targets),
      draftSnapshot,
      readPoem,
    );
    console.log(JSON.stringify(result));
  } finally {
    db.close();
  }
}
if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  await main();
