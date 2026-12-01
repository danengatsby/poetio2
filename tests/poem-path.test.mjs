// A poem's address is its original title in plain letters plus the start of its id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';

const { poemSlug, poemPath, poemKey, parsePoemRef } = await tsImport('../lib/poem-path.ts', import.meta.url);
const id = 'a7407c3a-e853-4515-85be-a3089217aa3c';

test('titles become lower-case ASCII words in every site language', () => {
  assert.equal(poemSlug('Roata de fum și stele'), 'roata-de-fum-si-stele');
  // Comma-below and cedilla forms of ș and ț, and the other Romanian letters.
  assert.equal(poemSlug('Șoaptă, ţărm, Țară, ÎNCÂNTARE, ăla'), 'soapta-tarm-tara-incantare-ala');
  assert.equal(poemSlug('POȚI SĂ-ȚI AMINTEȘTI CINE ERAI'), 'poti-sa-ti-amintesti-cine-erai');
  assert.equal(poemSlug('Straße der Träume — Œuvre, naïve, ¿Qué?'), 'strasse-der-traume-oeuvre-naive-que');
  assert.equal(poemSlug('  «…»  '), '');
  assert.equal(poemSlug('Ora 12:30'), 'ora-12-30');
});

test('long titles stop at a whole word within 60 characters', () => {
  const slug = poemSlug('Cea mai prețioasă călătorie este aceea pe care o facem spre sufletul nostru, singuri,');
  assert.equal(slug, 'cea-mai-pretioasa-calatorie-este-aceea-pe-care-o-facem-spre');
  assert(slug.length <= 60);
  assert.equal(poemSlug('x'.repeat(80)), 'x'.repeat(60));
});

test('the address ends with the id key and is read back from any title', () => {
  assert.equal(poemKey(id), 'a7407c3a');
  assert.equal(poemKey('original-3'), 'original-3');
  assert.equal(poemPath({ id, title: 'Roata de fum și stele' }), '/poeme/roata-de-fum-si-stele-a7407c3a');
  assert.equal(poemPath({ id, title: '…' }), '/poeme/a7407c3a');
  assert.equal(poemPath({ id: 'original-3', title: 'Lumina' }), '/poeme/lumina-original-3');
  // A title that ends in something like a key still ends with the real key.
  assert.equal(poemPath({ id, title: 'Cafe deadbeef' }), '/poeme/cafe-deadbeef-a7407c3a');
  assert.deepEqual(parsePoemRef('cafe-deadbeef-a7407c3a'), { prefix: 'a7407c3a' });
  assert.deepEqual(parsePoemRef('roata-de-fum-si-stele-a7407c3a'), { prefix: 'a7407c3a' });
  assert.deepEqual(parsePoemRef('orice-titlu-A7407C3A'), { prefix: 'a7407c3a' });
  assert.deepEqual(parsePoemRef('a7407c3a'), { prefix: 'a7407c3a' });
  assert.deepEqual(parsePoemRef(id), { id });
  assert.deepEqual(parsePoemRef(id.toUpperCase()), { id });
  assert.deepEqual(parsePoemRef('lumina-original-3'), { id: 'original-3' });
  assert.deepEqual(parsePoemRef('original-3'), { id: 'original-3' });
  for (const ref of ['', 'roata', 'roata-a7407c3', 'roata-a7407c3g', 'roataa7407c3a', 'original-7', 'x-original-0'])
    assert.equal(parsePoemRef(ref), null, ref);
});
