// How readers find their way: the search field, readable poem links in the collection,
// the forms of ?lang= people type, the not-found page and comment counts.
import { expect, test } from './test.mjs';
import { fixturePoems } from './fixture.mjs';

const [meeting] = fixturePoems;
const SITE = 'https://poetio.cloud';

test('the poem page opens directly on the collection, with mobile shortcuts and filters', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?lang=ro');
  await expect(page.locator('.welcome')).toHaveCount(0);
  await expect(page.locator('.collection-page-label')).toBeHidden();
  await expect(page.locator('.collection-opening')).toBeHidden();
  await expect(page.locator('#selected-poem h1')).toBeVisible();
  const nav = page.locator('.poem-quick-nav');
  await expect(nav.getByRole('link', { name: /Următorul/ })).toBeVisible();
  await expect(page.locator('.collection-pagination')).toBeHidden();
  await nav.getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByRole('searchbox')).toBeFocused();
  await nav.getByRole('button', { name: 'Răsfoiește' }).click();
  await expect(page.locator('.collection-pagination')).toBeVisible();
  const filters = page.locator('.collection-filters');
  await filters.locator('summary').click();
  await filters.locator('select[name=source]').selectOption('en-US');
  await filters.getByRole('button', { name: 'Aplică filtrele' }).click();
  await expect(page).toHaveURL(/[?&]source=en-US/);
  await expect(page.locator('.collection-titles')).toContainText('The kettle and the rain');
  await expect(page.locator('.collection-results')).toContainText(/\d+ poeme/);
});

test('the search field finds poems without diacritics and says when nothing matches', async ({ page }) => {
  await page.goto('/');
  const field = page.getByRole('search').getByRole('searchbox', { name: 'Caută în Poetio' });
  await field.fill('Intalnirea din crang');
  await field.press('Enter');
  await expect(page).toHaveURL(/[?&]q=Intalnirea\+din\+crang/);
  await expect(page.locator('.collection-titles').getByRole('link', { name: meeting.title })).toHaveCount(1);
  await expect(field).toHaveValue('Intalnirea din crang');
  await expect(page.getByRole('link', { name: 'Vezi toate poemele' })).toBeVisible();

  await field.fill('zzqqxx');
  await page.getByRole('search').getByRole('button', { name: 'Caută' }).click();
  await expect(page.getByText('Niciun poem nu conține „zzqqxx”. Încearcă alt cuvânt.')).toBeVisible();
});

test('collection links name the poem by its title, and a shared one previews that poem', async ({ page }) => {
  await page.goto('/');
  // A poem added by the editor: its id is a UUID (the sample poems keep short ids).
  const second = page.locator('.collection-titles a.poem-card:not([data-poem-id^="original-"])').first();
  const id = await second.getAttribute('data-poem-id');
  const title = await second.innerText();
  const href = new URL(await second.getAttribute('href'), 'http://localhost');
  const ref = href.searchParams.get('poem');
  expect(ref).not.toContain(id);
  expect(ref).toMatch(new RegExp(`^[a-z0-9-]+-${id.slice(0, 8)}$`));

  // Opened from a link, the collection shows that poem and describes it to link previews.
  await page.goto(href.pathname + href.search);
  await expect(page.locator('.collection-titles [aria-current]')).toHaveAttribute('data-poem-id', id);
  await expect(page.locator('#selected-poem-title')).toHaveText(title);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', title);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${SITE}/poeme/${ref}`);

  // Links made before December 2026 hold the id; they still open the same poem.
  await page.goto('/?' + new URLSearchParams({ poem: id }));
  await expect(page.locator('.collection-titles [aria-current]')).toHaveAttribute('data-poem-id', id);

  // Choosing another title puts its readable name in the address bar.
  const first = page.locator('.collection-titles a.poem-card').first();
  await first.click();
  expect(new URL(page.url()).searchParams.get('poem')).toMatch(/^[a-z0-9-]+-[0-9a-z-]+$/);
  expect(new URL(page.url()).searchParams.get('poem')).not.toBe(await first.getAttribute('data-poem-id'));
});

test('?lang=en and other usual forms lead to the site language', async ({ page }) => {
  for (const [asked, named] of [
    ['en', 'en-US'],
    ['EN', 'en-US'],
    ['en_GB', 'en-US'],
    ['fr-FR', 'fr'],
    ['DE', 'de'],
  ]) {
    const response = await page.request.get('/autor?lang=' + asked, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    expect(response.headers().location).toBe('/autor?lang=' + named);
  }
  await page.goto('/?lang=en&q=labirintul');
  expect(new URL(page.url()).searchParams.get('lang')).toBe('en-US');
  expect(new URL(page.url()).searchParams.get('q')).toBe('labirintul');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en-US');
  await expect(page.getByRole('search').getByRole('searchbox', { name: 'Search Poetio' })).toBeVisible();
  // A value that names no language is left alone and the page stays in Romanian.
  const unknown = await page.request.get('/autor?lang=xx', { maxRedirects: 0 });
  expect(unknown.status()).toBe(200);
});

test('an unknown address gets a not-found page in the reader’s language, with ways back', async ({ page }) => {
  for (const path of ['/pagina-care-nu-exista', '/poeme/nu-exista-00000000']) {
    const response = await page.goto(path);
    expect(response.status()).toBe(404);
    await expect(page).toHaveTitle('Pagina nu există — Poetio');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Pagina nu există');
    await expect(page.locator('meta[name="robots"]')).toHaveCount(1);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('header .nav-link[aria-current]')).toHaveCount(0);
  }
  await page.getByRole('link', { name: 'Mergi la poeme' }).click();
  await expect(page.locator('.collection-titles a.poem-card').first()).toBeVisible();

  const german = await page.goto('/gibt-es-nicht?lang=de');
  expect(german.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Diese Seite gibt es nicht');
  await expect(page.getByRole('link', { name: 'Zu den Gedichten' })).toHaveAttribute('href', '/?lang=de#collection');
});

test('cards show a comment count only once there are comments', async ({ page }) => {
  await page.goto('/carti');
  await expect(page.locator('.book-card, article').first()).toBeVisible();
  await expect(page.locator('.card-comment-count')).toHaveCount(0);
  await expect(page.getByText(/^0 comentarii$/)).toHaveCount(0);
});

test('audio-only language switch keeps the explicitly selected poem outside the new filter', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?lang=ro&audio=1');
  const candidate = page.locator('.collection-titles a').filter({ hasText: meeting.title });
  const ref = await candidate.getAttribute('href');
  await page.goto(ref);
  await expect(page.locator('#selected-poem-title')).toHaveText(meeting.title);
  await page.locator('.site-language-select').selectOption('en-US');
  await expect(page.locator('h1')).toHaveText(meeting.translated_title);
  await expect(page).toHaveURL(/\/poeme\//);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', meeting.translated_title);
  await expect(page.locator('.content-back')).toHaveAttribute('href', /audio=1/);
  const back = await page.locator('.content-back').getAttribute('href');
  expect(new URL(page.url()).searchParams.has('returnTo')).toBe(false);
  expect(back).toContain('audio=1');
  expect(back).not.toContain('poem=');
});

test('title directory waits for opening, and navigation updates canonical metadata', async ({ page }) => {
  await page.goto('/?lang=ro');
  await expect(page.locator('.reader-dialog a[href*="poem="]')).toHaveCount(0);
  await page.locator('.poem-quick-nav a').last().click();
  const title = page.locator('#selected-poem-title');
  await expect(page).toHaveURL(/poem=/);
  const href = new URL(await title.locator('a').getAttribute('href'), SITE);
  // The second sample has only its English original, even in the Romanian reader.
  await expect(title).toHaveAttribute('lang', 'en-US');
  const original = SITE + href.pathname + '?lang=en-US';
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', original);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', original);
  await expect(page.locator('link[hreflang="en-US"]')).toHaveAttribute('href', original);
  await expect(page.locator('link[hreflang="ro"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', await title.innerText());
  await page.goBack();
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', SITE + '/');
  await expect(page.locator('link[hreflang="ro"]')).toHaveAttribute('href', SITE + '/');
  await expect(page.locator('link[hreflang="en-US"]')).toHaveAttribute('href', SITE + '/?lang=en-US');
});
