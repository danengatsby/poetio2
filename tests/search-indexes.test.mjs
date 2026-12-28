import test from 'node:test';
import { migrateSearch, migratePoemSearchNfc, migrateSearchNormalization } from './migration-steps.mjs';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { openDatabase } from '../server/vps-storage.mjs';
// The owner's address is server configuration (lib/access.ts); tests use a placeholder.
process.env.POETIO_OWNER_EMAIL = 'owner@example.test';

const compiled = mkdtempSync(join(tmpdir(), 'poetio-search-code-'));
writeFileSync(join(compiled, 'package.json'), '{"type":"commonjs"}');
for (const folder of ['db', 'lib']) {
  mkdirSync(join(compiled, folder));
  for (const file of readdirSync(new URL('../' + folder, import.meta.url)).filter(file => file.endsWith('.ts'))) {
    writeFileSync(
      join(compiled, folder, file.replace(/\.ts$/, '.js')),
      ts.transpileModule(readFileSync(new URL('../' + folder + '/' + file, import.meta.url), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
      }).outputText,
    );
  }
}
process.on('exit', () => rmSync(compiled, { recursive: true, force: true }));
const require = createRequire(import.meta.url);
const { textMatch } = require(join(compiled, 'lib/book-text.js'));
const { createBookSearch } = require(join(compiled, 'db/book-search.js'));
const { discovery, titlePage, listPoemCards, feedPoems } = require(join(compiled, 'db/poem-collection.js'));
const { withoutLeadingTitle } = require(join(compiled, 'lib/poem-collection.js'));
const { listAdminPoems } = require(join(compiled, 'db/poem-admin-list.js'));
const { sitemapEntries } = require(join(compiled, 'db/sitemap.js'));
const { sqlFoldSearch, foldSearch } = require(join(compiled, 'lib/poem-search.js'));
const { saveBookText } = require(join(compiled, 'db/book-text.js'));
const migrations = readdirSync(new URL('../drizzle', import.meta.url))
  .filter(file => file.endsWith('.sql'))
  .sort();

function fixture(t, latest = true, before = '9999') {
  const directory = mkdtempSync(join(tmpdir(), 'poetio-search-db-')),
    path = join(directory, 'data.sqlite3');
  const sqlite = new DatabaseSync(path);
  for (const name of migrations.filter(name => name < before && (latest || name < '0017')))
    sqlite.exec(readFileSync(new URL('../drizzle/' + name, import.meta.url), 'utf8'));
  sqlite.exec("INSERT INTO collection_meta VALUES ('initial_poems_v1','complete'),('poem_languages_v1','complete')");
  t.after(() => {
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { sqlite, path };
}
function poem(sqlite, content, title = 'Poem') {
  const id = crypto.randomUUID();
  sqlite
    .prepare(
      'INSERT INTO poems (id,title,author,theme,content,translated_title,translated_theme,translated_content,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    )
    .run(id, title, 'Ștefan', 'Lumină', content, 'English', 'Light', 'Translated words', 1, 1);
  return id;
}
function file(sqlite) {
  const id = crypto.randomUUID();
  sqlite
    .prepare('INSERT INTO book_files VALUES(?,?,?,?,?,?,?,?)')
    .run(id, 'fixture', 'book.pdf', 'application/pdf', 1, 'hash', 'owner@example.test', 1);
  return { id, owner_email: 'owner@example.test', content_hash: 'hash' };
}

test('search migration preserves published records and history, is repeatable, and detects partial schemas', async t => {
  const { sqlite, path } = fixture(t, false);
  const id = poem(sqlite, 'Şir de versuri — țară'),
    book = file(sqlite);
  sqlite.prepare('INSERT INTO book_page_texts VALUES(?,?,?,?,?,?)').run(book.id, 1, 'Corectură verificată', 'ro', 3, 1);
  const poems = sqlite.prepare('SELECT * FROM poems').all(),
    history = sqlite.prepare('SELECT * FROM content_history').all();
  assert.equal(await migrateSearch(path), true);
  assert.equal(await migrateSearch(path), false);
  assert.deepEqual(sqlite.prepare('SELECT * FROM poems').all(), poems);
  assert.deepEqual(sqlite.prepare('SELECT * FROM content_history').all(), history);
  assert.equal(
    sqlite.prepare('SELECT content FROM poem_search WHERE poem_id=?').get(id).content,
    'sir de versuri — tara',
  );
  assert.equal(sqlite.prepare('SELECT content FROM book_search_pages').get().content, 'Corectură verificată');
  sqlite.exec("BEGIN; UPDATE poems SET content='Altă versiune'; ROLLBACK");
  assert.equal(sqlite.prepare('SELECT content FROM poem_search').get().content, 'sir de versuri — tara');
  assert.equal(
    sqlite.prepare('SELECT rowid FROM poem_search_fts WHERE poem_search_fts MATCH ?').all('"versiune"').length,
    0,
  );
  sqlite.exec('DROP TRIGGER poem_search_update');
  await assert.rejects(migrateSearch(path), /does not match the recorded migrations/);
});

test('indexed poem searches preserve literal substring, diacritic, short-query and theme semantics through edits and deletes', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  poem(sqlite, 'Șir și Ţară\n100% [dar] "NOT" OR luna\nabc def 😀😀😀');
  const other = poem(sqlite, 'Doar alt text', 'O întoarcere');
  for (const query of ['sir', 'țară', 'și', 'a', '100%', '[dar]', '"NOT"', 'OR', 'bc d', '😀😀😀', 'absent', 'a\0b']) {
    const columns = ['title', 'content', 'translated_title', 'translated_content'];
    const expected = sqlite
      .prepare(
        `SELECT id FROM poems WHERE ${columns.map(column => `instr(${sqlFoldSearch(column)}, ?) > 0`).join(' OR ')} ORDER BY created_at,id`,
      )
      .all(...columns.map(() => foldSearch(query)))
      .map(row => row.id);
    assert.deepEqual(
      (await listPoemCards(db, { q: query })).poems.map(row => row.id),
      expected,
      query,
    );
  }
  assert.equal((await listPoemCards(db, { theme: 'lumina' })).total, 2);
  assert.equal((await listAdminPoems(db, { q: 'stefan' })).total, 2);
  sqlite.prepare('UPDATE poems SET content=? WHERE id=?').run('Expresie proaspătă', other);
  assert.equal((await listPoemCards(db, { q: 'proaspata' })).total, 1);
  sqlite.prepare('DELETE FROM poems WHERE id=?').run(other);
  assert.equal((await listPoemCards(db, { q: 'proaspata' })).total, 0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM poem_search').get().n, 1);
});

test('pasted Romanian search terms match composed terms in poems, themes and the editor', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  const id = poem(sqlite, 'În labirintul amintirilor');
  for (const q of ['În labirintul', 'În labirintul'.normalize('NFD'), 'In labirintul']) {
    assert.deepEqual(
      (await listPoemCards(db, { q, theme: 'Lumină'.normalize('NFD') })).poems.map(p => p.id),
      [id],
    );
    assert.deepEqual(
      (await listAdminPoems(db, { q })).poems.map(p => p.id),
      [id],
    );
  }
});

test('book matches address the original text after composition and case expansion', () => {
  for (const [text, query, expected] of [
    ['Șară', 'Șa'.normalize('NFD'), 'Șa'],
    ['Șară'.normalize('NFD'), 'sa', 'Șa'.normalize('NFD')],
    ['Café bun'.normalize('NFD'), 'bun', 'bun'],
    ['İarna vine', 'vine', 'vine'],
    ['🌙 ȘȚ', 'st', 'ȘȚ'],
  ]) {
    const range = textMatch(text, query);
    assert.ok(range);
    assert.equal(text.slice(range.start, range.end), expected);
  }
  assert.equal(textMatch('Pagină', 'absent'), null);
});

test('book searches paginate reusable text, survive service recreation and expose current corrections immediately', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  const book = file(sqlite);
  let calls = 0;
  const renderer = {
    info: async () => ({ pages: 45 }),
    text: async (_, page) => {
      calls++;
      return { text: `Șir de versuri ${page}`, source: 'pdf' };
    },
  };
  const service = createBookSearch(db, renderer);
  assert.equal((await service.search(book, 'sir')).status, 'preparing');
  await service.idle();
  const first = await service.search(book, 'sir'),
    second = await service.search(book, 'sir', 20),
    third = await service.search(book, 'sir', 40);
  assert.equal(first.total, 45);
  assert(first.hasMore);
  assert.equal(first.results.length, 20);
  assert.equal(new Set([...first.results, ...second.results, ...third.results].map(row => row.page)).size, 45);
  assert.equal(calls, 45);
  const restarted = createBookSearch(db, {
    info: () => {
      throw new Error('Already prepared');
    },
    text: renderer.text,
  });
  assert.equal((await restarted.search(book, 'versuri')).status, 'ready');
  assert.equal(calls, 45);
  sqlite.prepare('INSERT INTO book_page_texts VALUES(?,?,?,?,?,?)').run(book.id, 2, 'Corectură unică', 'ro', 1, 1);
  assert.equal((await restarted.search(book, 'unica')).results[0].page, 2);
  assert.equal((await restarted.search(book, 'versuri')).total, 44);
  sqlite.prepare('UPDATE book_page_texts SET content=?,revision=2 WHERE file_id=?').run('Revizie nouă', book.id);
  assert.equal((await restarted.search(book, 'unica')).total, 0);
  assert.equal((await restarted.search(book, 'revizie')).total, 1);
});

test('missing book pages stay explicit, retry only missing work, and corrections win an extraction race', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  const book = file(sqlite);
  let fail = true,
    calls = 0;
  const renderer = {
    info: async () => ({ pages: 3 }),
    text: async (_, page) => {
      calls++;
      if (page === 2 && fail) throw new Error('OCR unavailable');
      return { text: 'Original păstrat', source: 'pdf' };
    },
  };
  const service = createBookSearch(db, renderer);
  await service.search(book, 'original');
  await service.idle();
  assert.equal((await service.search(book, 'original')).unavailable, 1);
  const verified = await service.search(
    { ...book, content_hash: 'bc0efbf8363d10346bf3924f33456870273b2c5fa8cc7b275d698daf0fe0898d' },
    'original',
  );
  assert.equal(verified.unavailable, 0);
  assert.deepEqual(verified.blank, [2]);
  fail = false;
  await service.search(book, 'original', 0, true);
  await service.idle();
  assert.equal((await service.search(book, 'original')).unavailable, 0);
  assert.equal(calls, 4);
  const racing = file(sqlite);
  let release;
  const gate = new Promise(resolve => {
    release = resolve;
  });
  const slow = createBookSearch(db, {
    info: async () => ({ pages: 1 }),
    text: async () => {
      await gate;
      return { text: 'Text vechi', source: 'pdf' };
    },
  });
  await slow.search(racing, 'corect');
  sqlite.prepare('INSERT INTO book_page_texts VALUES(?,?,?,?,?,?)').run(racing.id, 1, 'Text corect nou', 'ro', 1, 1);
  release();
  await slow.idle();
  assert.equal((await slow.search(racing, 'corect')).total, 1);
  assert.equal((await slow.search(racing, 'vechi')).total, 0);
  for (const query of ['', 'a', 'x'.repeat(121), 'a\0b'])
    await assert.rejects(service.search(book, query), { status: 400 });
});

test('sitemap returns only paths and timestamps even for large poem bodies', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  const id = poem(sqlite, 'secret-tail'.repeat(3000));
  // A version needs both a title and a text: a title alone (de) is not a German page.
  sqlite
    .prepare("UPDATE poems SET it_title='Titolo', it_content='Versi', de_title='Nur Titel', de_content=' ' WHERE id=?")
    .run(id);
  // A film keeps one address, like a book: its title and description are the original's.
  const film = crypto.randomUUID(),
    still = crypto.randomUUID();
  sqlite
    .prepare('INSERT INTO video_files VALUES(?,?,?,?,?,?,?,?)')
    .run(still, 'film', 'film.mp4', 'video/mp4', 1, 'hash', 'owner@example.test', 1);
  sqlite
    .prepare('INSERT INTO videos (id,title,file_id,created_at,updated_at) VALUES(?,?,?,?,?)')
    .run(film, 'Film', still, 1, 2);
  const entries = await sitemapEntries(db);
  const { poemPath } = require(join(compiled, 'lib/poem-path.js'));
  const title = sqlite.prepare('SELECT title FROM poems WHERE id=?').get(id).title;
  const entry = entries.find(row => row.path === poemPath({ id, title }));
  assert.match(entry.path, /^\/poeme\/[a-z0-9-]*[0-9a-f]{8}$/);
  assert.equal(entry.updated, 1);
  assert.deepEqual(entry.languages, ['ro', 'en-US', 'it']);
  assert.deepEqual(entries.find(row => row.path === '/autor').languages, ['ro', 'en-US', 'fr', 'de', 'es', 'it']);
  assert.deepEqual(
    entries.find(row => row.path === '/video/' + film),
    { path: '/video/' + film, updated: 2, languages: null },
  );
  assert(entries.every(row => Object.keys(row).sort().join(',') === 'languages,path,updated'));
  assert.equal(JSON.stringify(entries).includes('secret-tail'), false);
});

test('summaries skip a first line that repeats the title', () => {
  assert.equal(withoutLeadingTitle('Madre Blu\n\nL’ora blu si stende', 'Madre Blu'), '\nL’ora blu si stende');
  assert.equal(withoutLeadingTitle('\n  mama albastră.\nOra', 'Mama Albastră'), 'Ora');
  assert.equal(withoutLeadingTitle('Ma\u0306r\nverse', 'Măr'), 'verse', 'decomposed diacritics match');
  assert.equal(withoutLeadingTitle('Prima linie\nA doua', 'Alt titlu'), 'Prima linie\nA doua');
  assert.equal(withoutLeadingTitle('Text', ''), 'Text');
});

test('normalization migration repairs existing projections without changing editorial records', async t => {
  const { sqlite, path } = fixture(t, false),
    id = poem(sqlite, 'CAFÉ ȘI ȚARĂ'),
    book = file(sqlite);
  sqlite.prepare('INSERT INTO book_page_texts VALUES(?,?,?,?,?,?)').run(book.id, 1, 'CAFÉ ȘI ȚARĂ', 'ro', 3, 1);
  const originals = ['poems', 'book_page_texts', 'content_history'].map(name =>
    sqlite.prepare(`SELECT * FROM ${name}`).all(),
  );
  await migrateSearch(path);
  assert.equal(await migrateSearchNormalization(path), true);
  assert.equal(await migrateSearchNormalization(path), false);
  assert.deepEqual(
    ['poems', 'book_page_texts', 'content_history'].map(name => sqlite.prepare(`SELECT * FROM ${name}`).all()),
    originals,
  );
  assert.equal(sqlite.prepare('SELECT content FROM poem_search WHERE poem_id=?').get(id).content, 'café si tara');
  assert.equal(
    sqlite.prepare('SELECT search_text FROM book_search_pages WHERE file_id=?').get(book.id).search_text,
    'café si tara',
  );
});

test('Unicode matches survive unchanged editorial review, edits and service recreation', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  const book = file(sqlite),
    text = 'CAFÉ ȘI ȚARĂ — NAÏVE, ΜΟΥΣΑ, İ, 𐐀';
  const renderer = { info: async () => ({ pages: 1 }), text: async () => ({ text, source: 'pdf' }) };
  const service = createBookSearch(db, renderer);
  await service.search(book, 'café');
  await service.idle();
  assert.equal((await service.search(book, 'café')).total, 1);
  await saveBookText(db, book, 1, { text, language: 'ro', reviewed: true, revision: 0 }, renderer);
  const restarted = createBookSearch(db, renderer);
  for (const query of ['café', 'tara', 'naïve', 'μουσα'])
    assert.equal((await restarted.search(book, query)).total, 1, query);
  const projection = sqlite
    .prepare('SELECT search_text FROM book_search_pages WHERE file_id=?')
    .get(book.id).search_text;
  assert.equal(projection, foldSearch(text));
  const id = poem(sqlite, text);
  assert.equal((await listPoemCards(db, { q: 'café' })).total, 1);
  assert.equal((await listAdminPoems(db, { q: 'naïve' })).total, 1);
  sqlite.prepare('UPDATE poems SET content=? WHERE id=?').run('CAFÉ NOU', id);
  assert.equal((await listPoemCards(db, { q: 'café nou' })).total, 1);
  assert.equal((await listPoemCards(db, { q: 'naïve' })).total, 0);
});

test('long repetitive searches preserve exact results without long positional FTS phrases or event-loop stalls', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  sqlite.exec('BEGIN');
  for (let index = 0; index < 500; index++) poem(sqlite, 'a'.repeat(30000));
  sqlite.exec('COMMIT');
  for (const query of ['a'.repeat(30), 'a'.repeat(120)]) {
    const began = performance.now(),
      timer = new Promise(resolve => setTimeout(() => resolve(performance.now() - began), 0));
    assert.equal((await listPoemCards(db, { q: query })).total, 500);
    assert(performance.now() - began < 1000, 'Repetitive search exceeded one second');
    assert((await timer) < 1000, 'Repetitive search blocked the event loop');
    assert.equal((await listAdminPoems(db, { q: query })).total, 500);
  }
  assert.equal((await listPoemCards(db, { q: 'aaa missing suffix' })).total, 0);
});

test('NFC index rebuild preserves existing originals and covers subsequent imports and edits', async t => {
  const { sqlite, path } = fixture(t, true, '0020');
  const ids = ['NFC', 'NFD'].map(form => {
    const id = poem(sqlite, 'Întâlnirea din crâng'.normalize(form), 'Șoapte'.normalize(form));
    sqlite
      .prepare('UPDATE poems SET theme=?, translated_title=? WHERE id=?')
      .run('Lumină'.normalize(form), 'Café'.normalize(form), id);
    return id;
  });
  const originals = () =>
    ['poems', 'content_history'].map(table => sqlite.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all());
  const before = originals();
  await migratePoemSearchNfc(path);
  await migratePoemSearchNfc(path);
  assert.deepEqual(originals(), before);
  // The application code below expects the latest schema (0024 added the French columns).
  for (const name of migrations.filter(name => name > '0021'))
    sqlite.exec(readFileSync(new URL('../drizzle/' + name, import.meta.url), 'utf8'));
  const db = openDatabase(path);
  t.after(() => db.close());
  for (const q of [
    'Întâlnirea din crâng',
    'Întâlnirea din crâng'.normalize('NFD'),
    'Intalnirea din crang',
    'Soapte',
    'Café',
  ]) {
    assert.deepEqual(new Set((await listPoemCards(db, { q, theme: 'Lumina' })).poems.map(row => row.id)), new Set(ids));
    assert.equal((await listAdminPoems(db, { q })).total, 2);
  }
  assert.equal((await listPoemCards(db, { q: 'cafe' })).total, 0);
  const imported = poem(sqlite, 'Șuvoi'.normalize('NFD'));
  assert.deepEqual(
    (await listPoemCards(db, { q: 'suvoi' })).poems.map(row => row.id),
    [imported],
  );
  sqlite.prepare('UPDATE poems SET content=? WHERE id=?').run('Măceș'.normalize('NFD'), imported);
  assert.equal((await listAdminPoems(db, { q: 'suvoi' })).total, 0);
  assert.equal((await listAdminPoems(db, { q: 'maces' })).total, 1);
});

test('RSS filters by language before limiting to 50 and preserves stable ties', async t => {
  const { sqlite, path } = fixture(t);
  const ids = Array.from({ length: 55 }, (_, index) => poem(sqlite, 'Original', 'Poem ' + index));
  const newest = ids[54];
  sqlite.prepare("UPDATE poems SET created_at=2,fr_title='Titre',fr_content='Texte' WHERE id=?").run(newest);
  const db = openDatabase(path);
  try {
    const french = await feedPoems(db, 'fr');
    assert.deepEqual(
      french.map(row => [row.id, row.language, row.title, row.content]),
      [[newest, 'fr', 'Titre', 'Texte']],
    );
    // A translated poem outside the first 50 originals must not disappear.
    sqlite.prepare('UPDATE poems SET created_at=3 WHERE id<>?').run(newest);
    assert.deepEqual(
      (await feedPoems(db, 'fr')).map(row => row.id),
      [newest],
    );
    assert.deepEqual(await feedPoems(db, 'it'), []);
    sqlite.prepare('UPDATE poems SET created_at=1 WHERE id<>?').run(newest);
    const rows = await feedPoems(db, 'ro');
    assert.equal(rows.length, 50);
    assert.deepEqual(
      rows.map(r => r.id),
      [newest, ...ids.slice(0, 54).sort().slice(0, 49)],
    );
    assert.equal(rows[0].language, 'ro');
    assert.equal(rows[1].language, 'ro');
    assert.equal(rows[0].content, 'Original');
    assert.equal(rows[1].content, 'Original');
  } finally {
    db.close();
  }
});

test('playlist playback and translated matches keep the same collection order across pages', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  const ids = Array.from({ length: 12 }, () => poem(sqlite, 'O noapte de iubire')).sort();
  sqlite.exec(
    "INSERT INTO poem_audio VALUES('recording','key','file.mp3','audio/mpeg',1,'hash','owner@example.test',1)",
  );
  sqlite.exec("UPDATE poems SET audio_ro_id='recording'");
  poem(sqlite, 'Iubire fără sunet');
  const first = await listPoemCards(db, { lista: 'iubire' });
  assert.deepEqual(first.sequence, ids);
  assert.deepEqual(
    first.poems.map(p => p.id),
    ids.slice(0, 9),
  );
  const second = await listPoemCards(db, { lista: 'iubire', poem: ids[9], q: 'translated words' });
  assert.equal(second.page, 2);
  assert.equal(second.poems[0].id, ids[9]);
  assert.deepEqual(second.poems[0].match, { language: 'en-US', excerpt: 'Translated words', inTitle: false });
});

test('recommendations share a catalog across languages and refresh after editorial changes on another connection', async t => {
  const { suggestions } = require(join(compiled, 'db/related-reading.js'));
  const { sqlite, path } = fixture(t);
  const id = poem(sqlite, 'Iubire', 'O iubire');
  const pdf = file(sqlite);
  sqlite.prepare("INSERT INTO books(id,title,file_id,created_at,updated_at) VALUES('b','Iubire',?,1,1)").run(pdf.id);
  sqlite.exec(`INSERT INTO video_files VALUES('f','k','n','video/mp4',1,'h','o',1);
    INSERT INTO videos(id,title,file_id,created_at,updated_at) VALUES ('z','Iubire','f',1,1), ('a','Iubire','f',1,1);`);
  const db = openDatabase(path);
  t.after(() => db.close());
  let scans = 0;
  const tracked = {
    ...db,
    prepare(sql) {
      if (/FROM (poems|videos|books)\b/i.test(sql)) scans++;
      return db.prepare(sql);
    },
  };
  assert.deepEqual(await suggestions(tracked, 'book', [], 'ro'), {});
  assert.equal(scans, 0);
  const [ro, en] = await Promise.all(['ro', 'en-US'].map(lang => suggestions(tracked, 'book', ['b'], lang)));
  assert.equal(scans, 3);
  assert.equal(ro.b.find(item => item.kind === 'poem').title, 'O iubire');
  assert.equal(en.b.find(item => item.kind === 'poem').title, 'English');
  assert.equal(en.b.find(item => item.kind === 'poem').path, ro.b.find(item => item.kind === 'poem').path);
  assert.equal(ro.b.find(item => item.kind === 'video').id, 'a');
  sqlite.exec("INSERT INTO shop_settings VALUES ('currency','RON')");
  assert.deepEqual(await suggestions(tracked, 'book', ['b', 'missing'], 'ro'), ro);
  assert.deepEqual(
    (await suggestions(tracked, 'poem', [id], 'fr'))[id].map(x => x.id),
    ['a', 'b'],
  );
  assert.equal(scans, 3);
  sqlite.exec("UPDATE poems SET translated_title='Love', fr_title='Amour', fr_content='Texte'");
  assert.equal((await suggestions(tracked, 'book', ['b'], 'fr')).b.find(item => item.kind === 'poem').title, 'Amour');
  assert.equal(scans, 6);
  sqlite.exec("DELETE FROM videos WHERE id='a'");
  assert.equal((await suggestions(tracked, 'book', ['b'], 'en-US')).b.find(item => item.kind === 'video').id, 'z');
  sqlite.exec("UPDATE books SET title='Zăpadă'");
  assert.deepEqual(await suggestions(tracked, 'book', ['b'], 'ro'), { b: [] });
  const winter = poem(sqlite, 'Iarnă');
  assert.equal((await suggestions(tracked, 'book', ['b'], 'ro')).b[0].id, winter);
});

test('the initial navigation stays bounded at 2528 poems, including empty results and filtered audio', async t => {
  const { sqlite, path } = fixture(t),
    db = openDatabase(path);
  t.after(() => db.close());
  sqlite.exec('BEGIN');
  const ids = Array.from({ length: 2528 }, (_, i) =>
    poem(sqlite, 'Zori', i === 51 ? 'Șoapte ascunse' : 'Titlul ' + i),
  ).sort();
  sqlite.exec("INSERT INTO poem_audio VALUES('rec','key','file.mp3','audio/mpeg',1,'hash','owner@example.test',1)");
  sqlite.prepare("UPDATE poems SET audio_ro_id='rec' WHERE id=?").run(ids[20]);
  sqlite.exec('COMMIT');
  for (const params of [{}, { q: 'zori' }, { q: 'nimic' }]) {
    const page = await listPoemCards(db, params);
    const meta = await discovery(db, page);
    assert.equal(meta.titleCount, 2528);
    assert.ok(JSON.stringify(meta).length < 5000);
    if (params.q === 'nimic') {
      assert.equal(page.total, 0);
      assert.equal(meta.next, undefined);
    } else {
      assert.equal(meta.next.id, ids[9]);
      assert.equal(meta.nextAudio.id, ids[20]);
    }
  }
  const second = await discovery(db, await listPoemCards(db, { page: '2' }));
  assert.equal(second.previous.id, ids[8]);
  const part = await titlePage(db, 'ro', 0, '');
  assert.equal(part.titles.length, 50);
  assert.equal(part.more, true);
  assert.equal((await titlePage(db, 'ro', 50, '')).titles[0].id, ids[50]);
  assert.equal((await titlePage(db, 'ro', 0, 'soapte')).titles[0].title, 'Șoapte ascunse');
  assert.deepEqual(
    (await titlePage(db, 'ro', 0, '', [ids[2210]])).titles.map(t => t.id),
    [ids[2210]],
  );
});

test('translation batches skip drafts, preserve partial translations and never publish or supersede an edit', async t => {
  const { plan, generateDrafts } = await import('../scripts/translation-batch.mjs');
  const { sqlite } = fixture(t);
  const a = poem(sqlite, 'Original A'),
    b = poem(sqlite, 'Original B'),
    c = poem(sqlite, 'Original C');
  sqlite.prepare("UPDATE poems SET fr_title='Ébauche' WHERE id=?").run(a);
  sqlite
    .prepare("INSERT INTO content_drafts(id,kind,entity_id,title,snapshot,created_at) VALUES(?,'poem',?,'T','{}',1)")
    .run(crypto.randomUUID(), b);
  const { candidates, summary } = plan(sqlite);
  assert.equal(summary.skippedDrafts, 1);
  assert.equal(summary.requests, 7);
  const identity = (_, p) => p;
  const result = await generateDrafts(
    sqlite,
    candidates,
    2,
    async (row, targets) => {
      if (row.id === a) assert.deepEqual(targets, ['de', 'es', 'it']);
      if (row.id === c) sqlite.prepare('UPDATE poems SET revision=revision+1 WHERE id=?').run(c);
      return { translation: { de_content: 'Text' }, failed: targets.filter(x => x !== 'de') };
    },
    identity,
    p => p,
  );
  assert.equal(result.created, 1);
  assert.equal(result.skipped, 1);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM poems WHERE de_content='Text'").get().n, 0);
  assert.equal(plan(sqlite).candidates.length, 1);
  const saved = JSON.parse(sqlite.prepare('SELECT snapshot FROM content_drafts WHERE entity_id=?').get(a).snapshot);
  assert.equal(saved.fr_title, 'Ébauche');
  assert.equal(saved.de_content, 'Text');
});
