// The owner's address comes from the server configuration, never from the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';

const { isOwnerEmail, requireOwner } = await tsImport('../lib/access.ts', import.meta.url);
const request = email =>
  new Request('https://poetio.cloud/api/poems', email ? { headers: { 'x-poetio-owner': email } } : {});

test('without POETIO_OWNER_EMAIL nobody is the owner', () => {
  delete process.env.POETIO_OWNER_EMAIL;
  assert.equal(isOwnerEmail('owner@example.test'), false);
  assert.equal(isOwnerEmail(''), false);
  assert.equal(isOwnerEmail(undefined), false);
  process.env.POETIO_OWNER_EMAIL = '   ';
  assert.equal(isOwnerEmail(''), false);
  assert.throws(() => requireOwner(request('owner@example.test')), { status: 403 });
  delete process.env.POETIO_OWNER_EMAIL;
});

test('the configured address matches regardless of case and surrounding spaces', () => {
  process.env.POETIO_OWNER_EMAIL = ' Owner@Example.Test ';
  assert.equal(isOwnerEmail('owner@example.test'), true);
  assert.equal(isOwnerEmail(' OWNER@example.test'), true);
  assert.equal(isOwnerEmail('other@example.test'), false);
  assert.doesNotThrow(() => requireOwner(request('owner@example.test')));
  assert.throws(() => requireOwner(request('other@example.test')), { status: 403 });
  assert.throws(() => requireOwner(request()), { status: 401 });
  delete process.env.POETIO_OWNER_EMAIL;
});

test('only the header nginx sets identifies the owner; the name used before December 2026 is ignored', () => {
  process.env.POETIO_OWNER_EMAIL = 'owner@example.test';
  const legacy = new Request('https://poetio.cloud/api/poems', {
    headers: { 'oai-authenticated-user-email': 'owner@example.test' },
  });
  assert.throws(() => requireOwner(legacy), { status: 401 });
  delete process.env.POETIO_OWNER_EMAIL;
});

// nginx sends the owner's address only from $poetio_owner, which is empty unless a location
// that asks for the administration password sets it (deploy/poetio-app.conf, poetio-proxy.conf).
test('nginx sends the owner header from one variable, set only behind the administration password', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const read = name => readFileSync(new URL('../deploy/' + name, import.meta.url), 'utf8');
  const proxy = read('poetio-proxy.conf');
  assert.match(proxy, /^proxy_set_header X-Poetio-Owner \$poetio_owner;$/m);
  assert.match(proxy, /^proxy_set_header oai-authenticated-user-email \$poetio_owner;$/m);
  const app = read('poetio-app.conf').replace(/#.*$/gm, '');
  const reset = app.indexOf('set $poetio_owner "";');
  assert(reset >= 0 && reset < app.search(/^location /m), 'app.conf empties $poetio_owner before any location');
  const confs = readdirSync(new URL('../deploy/', import.meta.url)).filter(name => name.endsWith('.conf'));
  let protectedLocations = 0;
  for (const name of confs) {
    const text = read(name).replace(/#.*$/gm, '');
    if (name !== 'poetio-proxy.conf') {
      assert.doesNotMatch(text, /proxy_set_header\s+(x-poetio-owner|oai-authenticated-user-email)/i, name);
      for (const [line] of text.matchAll(/set \$poetio_owner\b[^;]*;/g))
        assert(['set $poetio_owner "";', 'set $poetio_owner $poetio_owner_email;'].includes(line), `${name}: ${line}`);
    }
    // Each location block that sets the address must also require the password.
    for (const match of text.matchAll(/location\s[^{]*\{/g)) {
      let depth = 1,
        end = match.index + match[0].length;
      while (depth && end < text.length) depth += { '{': 1, '}': -1 }[text[end++]] ?? 0;
      const block = text.slice(match.index, end);
      if (!block.includes('set $poetio_owner $poetio_owner_email;')) continue;
      protectedLocations++;
      assert.match(block, /auth_basic "[^"]+";/, `${name}: ${match[0]}`);
      assert.match(block, /auth_basic_user_file \/etc\/poetio\/admin\.htpasswd;/, `${name}: ${match[0]}`);
    }
  }
  // The administration area, its named fallbacks, and the three upload addresses.
  assert.equal(protectedLocations, 6);
});

test('new reader passwords allow long passphrases and symbols', async () => {
  const { validPassword } = await tsImport('../lib/reader.ts', import.meta.url);
  for (const value of ['poezie-lungă-2026!', 'Primăvară cu lumină', 'Șoaptă-lungă-2027!', '123456789012'])
    assert.equal(validPassword(value), true);
  for (const value of [null, 123456, '', 'short-pass', 'x'.repeat(129), 'POEM12\0'])
    assert.equal(validPassword(value), false);
});

test('reader emails allow tags and require a single valid mailbox and domain', async () => {
  const { readerEmail } = await tsImport('../lib/reader.ts', import.meta.url);
  assert.equal(readerEmail('  Reader+tag@letters.example.org '), 'Reader+tag@letters.example.org');
  for (const email of [
    null,
    1,
    '',
    'username',
    'two@@mail.test',
    'test@local',
    'a@.domain.test',
    'a..b@mail.test',
    'a b@mail.test',
    'a@-mail.test',
    'a@mail-.test',
    'a@b..test',
    'a@b.test,other@b.test',
    'a'.repeat(65) + '@mail.test',
    'a@' + 'a'.repeat(64) + '.test',
  ])
    assert.equal(readerEmail(email), '');
});

test('reader emails are unique, sessions expire and password changes revoke every older session and code', async t => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { migrate } = await import('../scripts/migrate.mjs');
  const { openDatabase } = await import('../server/vps-storage.mjs');
  const { accountAction, currentReader, sessionCookie } = await tsImport('../db/readers.ts', import.meta.url);
  const directory = mkdtempSync(join(tmpdir(), 'poetio-reader-'));
  const file = join(directory, 'test.sqlite3');
  await migrate(file, { create: true });
  const db = openDatabase(file);
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await db
    .prepare(
      "INSERT INTO poems(id,title,author,content,source_language,created_at,updated_at) VALUES('fav-poem','Favorit','Poet','Text','ro',1,1)",
    )
    .run();
  const email = 'Ana.Poezie+test@Example.test',
    password = 'Șoaptă-lungă-2026!',
    next = 'Primăvară cu lumină 2027!';
  const act = (action, fields = {}, cookie = null) =>
    accountAction(
      db,
      {
        action,
        email,
        password,
        ...(action === 'register' && { familyName: '  O’Neill-Șerban ', givenName: ' Ana   Maria ' }),
        ...fields,
        ...(action === 'register' && { repeatEmail: fields.repeatEmail ?? fields.email ?? email }),
      },
      cookie,
      '192.0.2.42',
    );
  for (const fields of [
    { givenName: undefined },
    { familyName: ' ' },
    { givenName: '@' },
    { familyName: 'A'.repeat(81) },
  ])
    await assert.rejects(act('register', fields), { status: 400, message: 'personal' });
  await assert.rejects(act('register', { password: 'parola' }), { status: 400, message: 'weak' });
  await assert.rejects(act('register', { email: 'unNume' }), { status: 400, message: 'email' });
  await assert.rejects(act('register', { repeatEmail: 'alt@example.test' }), { status: 400, message: 'emailMismatch' });
  process.env.POETIO_OWNER_EMAIL = 'owner@example.test';
  try {
    await assert.rejects(act('register', { email: 'OWNER@example.test' }), { status: 409, message: 'taken' });
  } finally {
    delete process.env.POETIO_OWNER_EMAIL;
  }
  const signup = await act('register', {
    role: 'admin',
    paid_at: Date.now(),
    email: ' ' + email + ' ',
    favoritesToImport: ['fav-poem', 'not-a-poem'],
  });
  assert.equal(signup.reader.email, email);
  assert.equal(signup.reader.role, 'free');
  assert.deepEqual(signup.reader.favorites, ['fav-poem']);
  const person = await db.prepare('select family_name,given_name from readers').first();
  assert.equal(person.family_name, 'O’Neill-Șerban');
  assert.equal(person.given_name, 'Ana Maria');
  assert.deepEqual(Object.keys(signup.reader).sort(), ['email', 'favorites', 'reference', 'role']);
  const first = sessionCookie(signup.token);
  const second = sessionCookie((await act('login')).token);
  await assert.rejects(act('register', { email: email.toLowerCase() }), { status: 409 });
  await assert.rejects(act('register', { email: email.toLowerCase(), favoritesToImport: ['fav-poem'] }), {
    status: 409,
    message: 'taken',
  });
  assert.equal((await db.prepare('select count(*) as n from reader_favorites').first()).n, 1);
  const row = await db.prepare('select password_hash,recovery_hash from readers').first();
  assert.match(row.password_hash, /^argon2id-v1\$/);
  assert.ok(!JSON.stringify(row).includes(password));
  assert.notEqual(row.recovery_hash, signup.recovery);
  assert.equal(await currentReader(db, 'fake=' + signup.token), null);
  assert.throws(() => requireOwner(new Request('https://poetio.cloud/api/admin', { headers: { cookie: first } })), {
    status: 401,
  });
  await assert.rejects(act('change', { current: 'wrong', password: next }, first), { status: 401 });
  await assert.rejects(act('change', { current: password, password: 'short-pass' }, first), {
    status: 400,
    message: 'weak',
  });
  const changed = await act('change', { current: password, password: next }, first);
  for (const old of [first, second]) assert.equal(await currentReader(db, old), null);
  await assert.rejects(act('login'), { status: 401 });
  await assert.rejects(act('recover', { code: signup.recovery }), { status: 401 });
  const third = sessionCookie(changed.token);
  assert.equal((await currentReader(db, third)).email, email);
  await db.prepare('UPDATE reader_sessions SET expires_at=0').run();
  assert.equal(await currentReader(db, third), null);
  await assert.rejects(act('delete', { password: next }, third), { status: 401 });
  await assert.rejects(act('recover', { code: changed.recovery, password: 'short-pass' }), {
    status: 400,
    message: 'weak',
  });
  const resets = await Promise.allSettled([
    act('recover', { code: changed.recovery }),
    act('recover', { code: changed.recovery }),
  ]);
  assert.equal(resets.filter(r => r.status === 'fulfilled').length, 1);
  const final = sessionCookie(resets.find(r => r.status === 'fulfilled').value.token);
  await act('delete', {}, final);
  assert.equal(await currentReader(db, final), null);
  assert.equal((await db.prepare('SELECT count(*) n FROM reader_sessions').first()).n, 0);
});
