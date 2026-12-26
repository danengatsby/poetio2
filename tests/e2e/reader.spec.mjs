import { expect, openSelectedPoemPage, test } from './test.mjs';
import { fixturePoems } from './fixture.mjs';

const meeting = 'Întâlnirea din crâng';
const poemIds = async page =>
  (await page.locator('[data-poem-id]').evaluateAll(cards => cards.map(card => card.dataset.poemId))).sort();

test('finds the same poems whether the query is composed, decomposed or unaccented', async ({ page }) => {
  const results = [];
  for (const query of [meeting, meeting.normalize('NFD'), 'Intalnirea din crang']) {
    await page.goto('/?' + new URLSearchParams({ lang: 'ro', q: query }) + '#collection');
    results.push(await poemIds(page));
  }
  // One poem stores its text composed, the other decomposed; both must match.
  expect(results[0]).toHaveLength(2);
  expect(results[1]).toEqual(results[0]);
  expect(results[2]).toEqual(results[0]);

  await page.goto('/?' + new URLSearchParams({ lang: 'ro', theme: 'Lumina de proba' }) + '#collection');
  expect(await poemIds(page)).toEqual(results[0]);
});

test('keeps the chosen language and search when returning to the collection', async ({ page }) => {
  await page.goto('/?' + new URLSearchParams({ lang: 'ro', q: 'labirintul' }) + '#collection');
  await openSelectedPoemPage(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(meeting);

  await page.getByRole('radiogroup', { name: 'Limba poemului' }).getByRole('radio', { name: 'English (US)' }).click();
  await expect(page).toHaveURL(/[?&]lang=en-US/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The meeting in the grove');

  await page.getByRole('link', { name: '← Back to collection' }).click();
  const url = new URL(page.url());
  expect(url.searchParams.get('lang')).toBe('en-US');
  expect(url.searchParams.get('q')).toBe('labirintul');
  await expect(page.getByRole('link', { name: 'View all poems' })).toBeVisible();
  await expect(page.locator('[data-poem-id]')).toHaveCount(1);
});

test('copies a link that holds only the poem and its language', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL });
  await page.goto('/?' + new URLSearchParams({ lang: 'ro', q: 'labirintul' }) + '#collection');
  await openSelectedPoemPage(page);
  await page.locator('header').getByRole('radio', { name: 'English (US)' }).click();
  await expect(page).toHaveURL(/[?&]lang=en-US/);
  const id = new URL(page.url()).pathname.split('/').at(-1);

  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Link copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${baseURL}/poeme/${id}?lang=en-US`);
});

test('collection pages have a canonical address and a sharing preview; favicon.ico exists', async ({
  page,
  request,
}) => {
  for (const [path, canonical, image] of [
    ['/', 'https://poetio.cloud/', '/assets/poetio-balloons.png'],
    ['/?lang=en-US', 'https://poetio.cloud/?lang=en-US', '/assets/poetio-balloons.png'],
    ['/carti', 'https://poetio.cloud/carti', '/assets/poetio-balloons.png'],
    ['/video', 'https://poetio.cloud/video', '/assets/poetio-balloons.png'],
    ['/autor', 'https://poetio.cloud/autor', '/assets/dan-enache.jpg'],
  ]) {
    await page.goto(path);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', canonical);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://poetio.cloud' + image);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /Poetio/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  }
  // Every page carries the enforced Content Security Policy and the Permissions-Policy.
  const home = await request.get('/');
  expect(home.headers()['content-security-policy']).toContain("default-src 'self'");
  // Inline scripts run only with this response's nonce, which changes on every page load.
  const scripts = response => response.headers()['content-security-policy'].match(/script-src ([^;]*)/)[1];
  expect(scripts(home)).toMatch(/^'self' 'nonce-[A-Za-z0-9+/]{22}=='$/);
  expect(scripts(await request.get('/'))).not.toBe(scripts(home));
  expect(scripts(await request.get('/api/visits'))).toBe("'self'");
  expect(home.headers()['content-security-policy-report-only']).toBeUndefined();
  expect(home.headers()['permissions-policy']).toContain('camera=()');
  const report = await request.post('/api/csp-report', {
    headers: { 'Content-Type': 'application/csp-report' },
    data: JSON.stringify({ 'csp-report': { 'document-uri': 'http://127.0.0.1/', 'violated-directive': 'img-src' } }),
  });
  expect(report.status()).toBe(204);
  const icon = await request.get('/favicon.ico');
  expect(icon.status()).toBe(200);
  expect(icon.headers()['content-type']).toMatch(/icon/);
  await page.goto('/');
  await expect(page.locator('link[rel="icon"][href="/favicon.ico"]')).toHaveCount(1);
  await expect(page.locator('link[rel="icon"][href="/favicon.svg"]')).toHaveCount(1);
});

test('the home page opens on the collection and a saved theme link leads to another reading', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const text of ['Fără grabă', 'Colecția', 'Unele lucruri se citesc pe îndelete.']) {
    await expect(page.locator('main').getByText(text, { exact: text !== 'Colecția' })).toHaveCount(0);
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    await page.locator('.collection-titles [aria-current]').innerText(),
  );
  await expect(page.getByRole('link', { name: 'Citește poemul', exact: true })).toHaveCount(0);
  // On phones the shortcut opens the same search form in place.
  await expect(page.locator('.filter-disclosure')).toHaveCount(0);
  const search = page.locator('.poem-quick-nav').getByRole('button', { name: 'Caută' });
  await expect(search).toHaveAttribute('aria-expanded', 'false');
  await search.click();
  await expect(search).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('search').getByRole('searchbox')).toHaveCount(1);
  await expect(page.getByRole('searchbox')).toBeFocused();
  await search.click();
  await expect(page.locator('.collection-search')).toBeHidden();
  await expect(page.locator('.collection-verses')).toBeInViewport();
  await page.goto('/?' + new URLSearchParams({ lang: 'ro', topic: 'lumina de proba' }) + '#collection');
  const cards = page.locator('[data-poem-id]');
  await expect(cards).toHaveCount(2);
  const collection = page.url();
  await cards.first().click();
  await openSelectedPoemPage(page);
  const first = page.url();
  const next = page.locator('.next-poem a');
  await expect(page.locator('.next-poem')).toContainText('Mai citește din tema');
  const title = (await next.innerText()).replace(/ →$/, '');
  await next.click();
  await expect(page).not.toHaveURL(first);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  await page.locator('.content-back').click();
  await expect(cards).toHaveCount(2);
  expect(new URL(page.url()).searchParams.get('topic')).toBe(new URL(collection).searchParams.get('topic'));
});

test('choosing a title updates the highlighted item and the single reading panel', async ({ page }) => {
  await page.route('**/api/poems/*/comments?*', route => {
    const poemId = new URL(route.request().url()).pathname.split('/')[3];
    return route.fulfill({
      json: {
        comments: [{ id: 'test', name: 'Cititor', content: poemId, created_at: 1720000000000 }],
        total: 1,
        hasMore: false,
      },
    });
  });
  await page.goto('/?' + new URLSearchParams({ lang: 'ro', theme: fixturePoems[0].theme }));
  const links = page.locator('.collection-titles a');
  const article = page.locator('#selected-poem');
  await expect(links.first()).toHaveAttribute('aria-current', 'true');
  await expect(article.getByRole('heading', { level: 1 })).toHaveText(await links.first().innerText());
  const [first, second] = fixturePoems;
  const select = poem => links.filter({ hasText: poem.title });
  await select(first).click();
  await expect(article.getByRole('heading', { level: 1 })).toHaveText(first.title);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const left = await page.locator('.collection-titles').boundingBox();
    const right = await article.boundingBox();
    const selector = article.getByRole('radiogroup', { name: 'Limba poemului' });
    const headerMenu = page.locator('header').getByRole('combobox', { name: 'Limba site-ului' });
    if (width > 760) {
      await expect(headerMenu).toBeHidden();
      await expect(selector.getByRole('radio')).toHaveText(['RO', 'EN', 'FR', 'DE', 'ES', 'IT']);
      const lastOption = await selector.getByRole('radio', { name: 'Italiano' }).boundingBox();
      expect(lastOption.x + lastOption.width).toBeLessThanOrEqual(right.x + right.width);
      expect(lastOption.y + lastOption.height).toBeLessThanOrEqual((await article.locator('h1').boundingBox()).y);
    } else {
      // Phones: one language menu in the header, filtered titles above a full-width poem.
      await expect(selector).toBeHidden();
      await expect(page.locator('header').getByRole('radiogroup')).toBeHidden();
      await expect(headerMenu).toBeVisible();
      expect((await headerMenu.boundingBox()).y).toBeLessThan((await page.locator('.header-nav').boundingBox()).y);
      expect(left.y + left.height).toBeLessThanOrEqual(right.y);
      expect(right.width).toBeGreaterThan(width * 0.8);
      await expect(article).toHaveCSS('overflow-y', 'visible');
      await expect(article.locator('.collection-verses')).toBeInViewport();
    }
    const toggle = article.locator('.poem-audio-toggle');
    if (width < 400) {
      await expect(article.locator('audio')).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAccessibleName(/Pauză/);
      await toggle.click();
      await expect(toggle).toHaveAccessibleName(/Ascultă/);
    } else {
      await expect(article.locator('audio')).toBeVisible();
    }
    if (width > 760) expect(left.x + left.width).toBeLessThan(right.x);
    expect(right.x + right.width).toBeLessThanOrEqual(width);
  }
  const audio = article.locator('audio');
  const oldAudio = await audio.elementHandle();
  const firstSource = await audio.getAttribute('src');
  await oldAudio.evaluate(element => element.play());
  const discussion = article.locator('.collection-verses ~ .poem-comments .comment-list p');
  await expect(discussion).toHaveText(await select(first).getAttribute('data-poem-id'));
  await select(second).focus();
  await page.keyboard.press('Enter');
  await expect(select(second)).toHaveAttribute('aria-current', 'true');
  await expect(audio).toHaveAttribute('src', /^\/api\/audio\//);
  expect(await audio.getAttribute('src')).not.toBe(firstSource);
  expect(await oldAudio.evaluate(element => element.paused && !element.hasAttribute('src'))).toBe(true);
  await expect(discussion).toHaveText(await select(second).getAttribute('data-poem-id'));
  await expect(page.locator('.collection-verses')).toHaveCount(1);
  expect(await page.locator('.collection-verses').textContent()).toBe(second.content);
  await expect(page.locator('.collection-titles [aria-current]')).toHaveCount(1);
  await page.goBack();
  await expect(select(first)).toHaveAttribute('aria-current', 'true');
  await page.goForward();
  await page.reload();
  await expect(article.getByRole('heading', { level: 1 })).toHaveText(second.title);
  await expect(select(second)).toHaveAttribute('aria-current', 'true');
  await expect(article.getByRole('link', { name: /Pagina poemului/ })).toHaveCount(0);
  await openSelectedPoemPage(page);
  await expect(page.locator('h1')).toHaveText(second.title);
  await page.locator('.content-back').click();
  await expect(select(second)).toHaveAttribute('aria-current', 'true');
  await article.getByRole('radio', { name: 'English (US)' }).click();
  await expect(page).toHaveURL(/#poem-language$/);
  await expect(article.getByRole('heading', { level: 1 })).toHaveText(second.translated_title);
  await expect(article.locator('audio')).toHaveCount(0);
});

test('the public reader shows nine poems at a time and returns to the same first page', async ({ page }) => {
  await page.goto('/');
  const links = page.locator('.collection-titles [data-poem-id]');
  const image = page.locator('.collection-feature-art img');
  await expect(image).toBeInViewport();
  await expect(links).toHaveCount(9);
  const first = await poemIds(page);
  const pagination = page.locator('#collection > .collection-pagination');
  await expect(pagination.locator('[aria-current=page]')).toHaveText('Pagina 1 din 2');
  await pagination.locator('[rel=next]').click();
  await expect(page.locator('.collection-results')).toHaveText(/^10–/);
  await expect(page).toHaveURL(/#collection-reader$/);
  await expect(page.locator('#selected-poem-title')).toBeInViewport();
  await expect(page.locator('.collection-reader')).toBeInViewport();
  await image.evaluate(element => element.decode());
  const second = await poemIds(page);
  expect(second.length).toBeGreaterThan(0);
  expect(second.length).toBeLessThanOrEqual(9);
  expect(second.filter(id => first.includes(id))).toEqual([]);
  await expect(links.first()).toHaveAttribute('aria-current', 'true');
  await expect(pagination.locator('[aria-current=page]')).toHaveText(/^Pagina 2 din /);
  await pagination.locator('[rel=prev]').click();
  expect(await poemIds(page)).toEqual(first);
  await expect(page).toHaveURL(/#collection-reader$/);
  await expect(page.locator('#selected-poem-title')).toBeInViewport();
  await expect(page.locator('.collection-reader')).toBeInViewport();
});

test('on a phone the poem page starts its verses on the first screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await openSelectedPoemPage(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('main > .reader-language-menu')).toBeHidden();
  const verses = await page.locator('.poem-reading-text').boundingBox();
  expect(verses.y + 80).toBeLessThan(844);
  await page.locator('header').getByRole('combobox', { name: 'Limba site-ului' }).selectOption('en-US');
  await expect(page).toHaveURL(/[?&]lang=en-US/);
  await expect(page.locator('header').getByRole('combobox', { name: 'Site language' })).toHaveValue('en-US');
});

test('mobile readers omit the reading controls and honor previously saved preferences', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.addInitScript(() => {
    localStorage.setItem('poetio:poem-reading:v1', JSON.stringify({ textSize: 1.5, width: 'narrow' }));
  });
  await page.goto('/');
  const verses = page.locator('.poem-reading-text');
  for (const view of ['collection', 'poem']) {
    if (view === 'poem') await openSelectedPoemPage(page);
    await expect(verses).toBeVisible();
    await expect(verses).toHaveCSS('font-weight', '400');
    await expect(verses).toHaveCSS('font-size', '24px');
    await expect(verses).toHaveAttribute('data-width', 'narrow');
    await expect(page.locator('.poem-reading-settings')).toHaveCount(0);
    await expect(page.getByText('Confort de lectură', { exact: true })).toHaveCount(0);
  }
});
