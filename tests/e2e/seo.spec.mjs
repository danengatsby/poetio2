// What search engines and feed readers see: hreflang with x-default, the multilingual sitemap and the RSS feed.
import { expect, test } from './test.mjs';
import { readFileSync } from 'node:fs';
import { fixturePoems, OWNER_EMAIL } from './fixture.mjs';

const [meeting] = fixturePoems;
// The editor test may rename this English-only poem; its title keeps this beginning.
const KETTLE = 'The kettle';
const SITE = 'https://poetio.cloud';

async function poemId(page, title) {
  await page.goto('/?' + new URLSearchParams({ q: title }));
  const card = page.locator('.collection-titles').getByRole('link', { name: title, exact: title !== KETTLE });
  return card.getAttribute('data-poem-id');
}

// A poem's page is named after its original title (lib/poem-path.ts); its id address moves there for good.
async function poemPage(page, title) {
  const id = await poemId(page, title);
  const response = await page.request.get(`/poeme/${id}?lang=it`, { maxRedirects: 0 });
  expect(response.status()).toBe(308);
  const target = new URL(response.headers().location, 'http://localhost');
  expect(target.search).toBe('?lang=it');
  expect(target.pathname).toMatch(new RegExp(`^/poeme/[a-z0-9-]+-${id.slice(0, 8)}$`));
  return target.pathname;
}

const wellFormed = (page, text) =>
  page.evaluate(
    source => !new DOMParser().parseFromString(source, 'application/xml').querySelector('parsererror'),
    text,
  );

test('a poem page names its language versions, x-default and the feed', async ({ page }) => {
  const id = await poemPage(page, meeting.title);
  await page.goto(`${id}?lang=it`);
  const alternates = page.locator('link[rel="alternate"][hreflang]');
  await expect(alternates).toHaveCount(7);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', `${SITE}${id}`);
  await expect(page.locator('link[hreflang="it"]')).toHaveAttribute('href', `${SITE}${id}?lang=it`);
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute(
    'href',
    `${SITE}/feed.xml?lang=it`,
  );
  // The poem opens with its title; the description starts after it.
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^ha passi di foglia/);

  const englishOnly = await poemPage(page, KETTLE);
  await page.goto(englishOnly);
  await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(2);
  await expect(page.locator('link[hreflang="en-US"]')).toHaveAttribute('href', `${SITE}${englishOnly}?lang=en-US`);
  const original = SITE + englishOnly + '?lang=en-US';
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', original);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', original);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', original);
  const work = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  expect(work).toMatchObject({ url: original, inLanguage: 'en-US', mainEntityOfPage: original });
  // An outdated title in the address still finds the poem and moves to the current one.
  const renamed = await page.request.get(englishOnly.replace(/^\/poeme\/[a-z0-9-]+-/, '/poeme/un-titlu-vechi-'), {
    maxRedirects: 0,
  });
  expect(renamed.status()).toBe(308);
  expect(renamed.headers().location).toBe(englishOnly);
});

test('/poeme leads to the collection, keeping the language', async ({ request }) => {
  for (const [from, to] of [
    ['/poeme', '/#collection'],
    ['/poeme?lang=fr', '/?lang=fr#collection'],
  ]) {
    const response = await request.get(from, { maxRedirects: 0 });
    expect(response.status(), from).toBe(308);
    expect(response.headers().location, from).toBe(to);
  }
});

test('Search Console can read its verification file at the root without redirects', async ({ request }) => {
  const name = 'googlecb01efc3032f636c.html';
  const response = await request.get('/' + name, { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(await response.text()).toBe('google-site-verification: ' + name);
});

test('Search Console can verify the homepage without running JavaScript', async ({ request, page }) => {
  for (const path of ['/', '/?lang=en-US']) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    const tokens = await page.evaluate(
      html => {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return Array.from(doc.head.querySelectorAll('meta[name="google-site-verification"]'), tag => tag.content);
      },
      await response.text(),
    );
    expect(tokens).toEqual(['_-VoqpmBerqC54h4QYm40FrQX_jIs3IcMuT-U2nNpAI']);
  }
});

test('the home page names the site and its author for search engines', async ({ page }) => {
  await page.goto('/?lang=fr');
  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const [site, person] = data['@graph'];
  expect(site).toMatchObject({ '@type': 'WebSite', name: 'Poetio', url: `${SITE}/?lang=fr`, inLanguage: 'fr' });
  expect(site.author['@id']).toBe(person['@id']);
  expect(person).toMatchObject({ '@type': 'Person', name: 'Dan Enache', url: `${SITE}/autor?lang=fr` });
  await page.goto('/autor?lang=fr');
  const profile = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  expect(profile).toMatchObject({ '@type': 'ProfilePage', url: person.url, mainEntity: person });
});

test('collection pages list all six languages and x-default', async ({ page }) => {
  await page.goto('/?lang=de');
  await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(7);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', `${SITE}/`);
  await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute(
    'href',
    `${SITE}/feed.xml?lang=de`,
  );
});

test('page two is a separate collection in every language and filters stay out of search', async ({ page }) => {
  await page.goto('/?lang=en-US&page=2');
  const url = SITE + '/?lang=en-US&page=2';
  await expect(page).toHaveTitle(/Dan Enache.*Page 2/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', url);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', url);
  await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', SITE + '/?page=2');
  await expect(page.locator('link[hreflang="fr"]')).toHaveAttribute('href', SITE + '/?lang=fr&page=2');
  const data = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent());
  const listing = data['@graph'].find(item => item['@type'] === 'CollectionPage');
  expect(listing.url).toBe(url);
  const entries = listing.mainEntity.itemListElement;
  expect(entries.length).toBeGreaterThan(0);
  expect(entries.map(item => item.name)).toEqual(
    (await page.locator('a.poem-card').allTextContents()).map(s => s.trim()),
  );
  for (const item of entries) expect(item.url).toMatch(/^https:\/\/poetio\.cloud\/poeme\//);
  for (const query of ['q=zzqqxx', 'audio=1', 'theme=test', 'source=ro', 'translation=without', 'lista=iubire']) {
    await page.goto('/?' + query);
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', 'noindex, follow');
    await expect(page.locator('link[rel=canonical],link[hreflang]')).toHaveCount(0);
  }
});

test('the sitemap lists each language version once, and every address answers', async ({ page, request }) => {
  const id = await poemPage(page, meeting.title);
  const englishOnly = await poemPage(page, KETTLE);
  const response = await request.get('/sitemap.xml');
  expect(response.status()).toBe(200);
  const xml = await response.text();
  expect(await wellFormed(page, xml)).toBe(true);
  const locs = await page.evaluate(
    source =>
      Array.from(
        new DOMParser().parseFromString(source, 'application/xml').querySelectorAll('loc'),
        el => el.textContent,
      ),
    xml,
  );
  expect(new Set(locs).size).toBe(locs.length);
  for (const language of ['', '?lang=en-US', '?lang=fr', '?lang=de', '?lang=es', '?lang=it'])
    expect(locs).toContain(`${SITE}${id}${language}`);
  expect(locs).toContain(SITE + '/?page=2');
  expect(locs).toContain(SITE + '/?lang=en-US&page=2');
  expect(locs).not.toContain(SITE + englishOnly);
  expect(locs).toContain(`${SITE}${englishOnly}?lang=en-US`);
  expect(locs).not.toContain(`${SITE}${englishOnly}?lang=it`);
  expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${id}"/>`);
  for (const loc of locs) expect((await request.get(loc.replace(SITE, ''))).status(), loc).toBe(200);
});

test('the RSS feed carries the poems in the chosen language', async ({ page, request }) => {
  const id = await poemPage(page, meeting.title);
  const response = await request.get('/feed.xml?lang=it');
  expect(response.headers()['content-type']).toContain('application/rss+xml');
  const xml = await response.text();
  expect(await wellFormed(page, xml)).toBe(true);
  expect(xml).toContain('<language>it</language>');
  expect(xml).toContain(`<title>${meeting.it_title}</title>`);
  expect(xml).toContain(`<link>${SITE}${id}?lang=it</link>`);
  expect(xml).toContain('<description>ha passi di foglia');
  // Language-specific feeds contain only actual translations.
  expect(xml).not.toContain(`<title>${KETTLE}`);
  for (const language of ['fr', 'de', 'es', 'it', 'en-US']) {
    const source = await (await request.get('/feed.xml?lang=' + language)).text();
    const links = Array.from(source.matchAll(/<item>.*?<link>(.*?)<\/link>/gs), match => match[1]);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(new URL(link).searchParams.get('lang')).toBe(language);
  }

  const romanian = await (await request.get('/feed.xml')).text();
  expect(romanian).toContain('<language>ro</language>');
  expect(romanian).toContain(`<title>${meeting.title}</title>`);
  expect(romanian).toContain(`<link>${SITE}${id}</link>`);
});

test('a film keeps one address in every site language and in the sitemap', async ({ page, request, baseURL }) => {
  const owner = { 'x-poetio-owner': OWNER_EMAIL, Origin: baseURL };
  const file = crypto.randomUUID(),
    id = crypto.randomUUID();
  const upload = await request.post('/api/video-files', {
    headers: { ...owner, 'Content-Type': 'video/mp4', 'X-File-Name': 'clip.mp4', 'X-Upload-Id': file },
    data: readFileSync(new URL('../fixtures/media/clip.mp4', import.meta.url)),
  });
  expect(upload.status()).toBe(201);
  const data = {
    id,
    title: 'Film pentru căutare',
    author: 'Editor',
    description: 'Un film despre ploaie.',
    file_id: file,
  };
  await expect.poll(async () => (await request.post('/api/videos', { headers: owner, data })).status()).toBe(201);

  for (const language of ['', '?lang=fr']) {
    await page.goto(`/video/${id}${language}`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}/video/${id}`);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', `${SITE}/video/${id}`);
    await expect(page.locator('link[rel="alternate"][hreflang]')).toHaveCount(0);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      language
        ? /Titre et description : roumain · Audio : roumain · Un film despre ploaie\./
        : /Titlu și descriere: română · Audio: română · Un film despre ploaie\./,
    );
  }

  const xml = await (await request.get('/sitemap.xml')).text();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  expect(locs.filter(loc => loc.startsWith(`${SITE}/video/${id}`))).toEqual([`${SITE}/video/${id}`]);
  expect(xml).not.toContain(`${SITE}/video/${id}?lang=`);
  // The film collection itself is translated, so it still lists every language.
  for (const language of ['', '?lang=en-US', '?lang=it']) expect(locs).toContain(`${SITE}/video${language}`);

  expect((await request.delete('/api/videos/' + id, { headers: owner, data: { revision: 1 } })).ok()).toBe(true);
});

test('reading context survives recommendations without creating extra request URLs', async ({ page }) => {
  await page.goto('/?lang=ro&q=labirintul');
  const first = page.locator('#selected-poem-title a');
  const dest = new URL(await first.getAttribute('href'), SITE);
  expect(dest.search).toBe('?lang=ro');
  const old = await page.request.get(
    dest.pathname + '?lang=ro&returnTo=' + encodeURIComponent('/?lang=ro&q=labirintul'),
    { maxRedirects: 0 },
  );
  expect(old.status()).toBe(308);
  const target = new URL(old.headers().location, SITE);
  expect(target.searchParams.has('returnTo')).toBe(false);
  expect(new URLSearchParams(target.hash.slice(1)).get('returnTo')).toContain('q=labirintul');
  await first.click();
  const back = page.locator('.content-back');
  await expect(back).toHaveAttribute('href', /q=labirintul/);
  const next = page.locator('.next-poem a');
  const link = new URL(await next.getAttribute('href'), SITE);
  expect(link.searchParams.has('returnTo')).toBe(false);
  await next.click();
  await page.reload();
  await expect(back).toHaveAttribute('href', /q=labirintul/);
  await back.click();
  await expect(page.locator('.collection-search input[type=search]')).toHaveValue('labirintul');
  await page.goto(dest.pathname + '#returnTo=' + encodeURIComponent('//invalid.example/'));
  await expect(back).toHaveAttribute('href', '/?lang=ro#collection');
});

test('the collection uses only prebuilt responsive images for its artwork', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const originals = [];
  page.on('request', req => {
    if (req.url().includes('/_next/image?')) originals.push(req.url());
  });
  await page.goto('/');
  const closing = page.locator('img.closing-art');
  await closing.scrollIntoViewIfNeeded();
  await expect.poll(() => closing.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  expect(await closing.evaluate(img => img.currentSrc)).toContain('/optimized/poetio-balloons-');
  expect(originals).toEqual([]);
});
