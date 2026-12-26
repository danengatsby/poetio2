import { test, expect } from './test.mjs';
import { fixtureBook, fixturePoems, OWNER_EMAIL } from './fixture.mjs';

test('only the authenticated owner sees the administration link in Options', async ({ page }) => {
  const menu = page.locator('.site-options');
  const link = menu.locator('a[href="/admin"]');
  await page.goto('/');
  await menu.locator('summary').click();
  await expect(link).toHaveCount(0);

  await page.setExtraHTTPHeaders({ 'x-poetio-owner': 'other@example.test' });
  await page.reload();
  await expect(link).toHaveCount(0);

  await page.setExtraHTTPHeaders({ 'x-poetio-owner': OWNER_EMAIL });
  await page.goto('/');
  await menu.locator('summary').click();
  await expect(link).toHaveAccessibleName('Administrare');
  await link.click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('header a[href="/"]').first()).toBeVisible();

  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/autor?lang=de');
  await menu.locator('summary').click();
  await expect(link).toHaveAccessibleName('Verwaltung');
  await expect(link).toBeInViewport();
  await page.setExtraHTTPHeaders({});
  await page.reload();
  await expect(link).toHaveCount(0);
});

test('a new visitor can read, save and reopen a poem on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const title = page.locator('#selected-poem-title');
  await expect(page.locator('.collection-verses')).toBeInViewport();
  const browse = page.getByRole('button', { name: 'Răsfoiește', exact: true });
  await browse.click();
  await page.getByRole('button', { name: /Răsfoiește \d+ de poeme/ }).click();
  const list = page.getByRole('dialog');
  await expect(list).toBeVisible();
  await list.getByRole('link', { name: fixturePoems[0].title, exact: true }).click();
  await expect(title).toHaveText(fixturePoems[0].title);
  await expect(page.locator('.reading-tools')).toHaveCount(0);
  const save = page.locator('.mobile-save button');
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await title.locator('a').click();
  await expect(page.getByRole('button', { name: 'Salvat', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Salvat', exact: true }).click();
  await page.getByRole('button', { name: 'Salvează', exact: true }).click();
  await page.reload();
  await page.goto('/?lang=ro');
  await browse.click();
  await page.getByRole('button', { name: /Favorite/ }).click();
  await expect(list.getByRole('link')).toHaveCount(1);
  await page.keyboard.press('Escape');
});

test('public search links to books, author, matching verses and resumes a bookmark', async ({ page }) => {
  await page.goto('/?q=dan+enache');
  await expect(page.locator('.related-results a[href^="/autor"]')).toBeVisible();
  await page.goto('/?q=labirintul');
  await expect(page.locator('#verse-match')).toHaveText(/labirintul/i);
  await expect(page.locator('.collection-results')).toHaveText('Un poem găsit');
  await page.goto('/?q=carte+de+proba');
  await page.locator('.related-results a[href^="/carti/"]').first().click();
  await expect(page.locator('h1')).toHaveText(fixtureBook.record.title);
  await page.goto('/carti/' + fixtureBook.record.id + '?pagina=5#lectura');
  await expect(page.locator('.book-controls-top input')).toHaveValue('5');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Object.keys(localStorage).some(
          k => k.startsWith('poetio:book-position:') && JSON.parse(localStorage[k]).page === 5,
        ),
      ),
    )
    .toBeTruthy();
  await page.goto('/carti');
  await expect(page.getByRole('link', { name: 'Continuă de la pagina 5' })).toBeVisible();
});

test('desktop reading is not clipped and the next title works across pages', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/');
  await expect(page.locator('.collection-detail')).toHaveCSS('overflow-y', 'visible');
  expect((await page.locator('.collection-verses').boundingBox()).y).toBeLessThan(740);
  await page.locator('.collection-titles a').last().click();
  const next = page.locator('.poem-steps a[rel=next]');
  const title = (await next.innerText()).replace(/ →$/, '');
  await next.click();
  await expect(page.locator('h1')).toHaveText(title);
  await expect(page.locator('.collection-results')).toContainText('10–');
  await page.locator('.poem-steps a[rel=prev]').click();
  await expect(page.locator('.collection-titles a').last()).toHaveAttribute('aria-current', 'true');
});

test('reading preferences, browser history and optional continuous audio', async ({ page }) => {
  await page.goto('/?theme=Lumina+de+proba');
  const first = page.locator('.collection-titles a').first();
  const second = page.locator('.collection-titles a').nth(1);
  await page.locator('.site-options summary').click();
  await page.getByLabel('Spațiere între rânduri').selectOption('2');
  await page.keyboard.press('Escape');
  await expect(page.locator('.collection-verses')).toHaveCSS('line-height', '36px');
  await page.getByLabel('Redare continuă').check();
  await page.locator('audio').evaluate(audio => audio.play());
  await expect(second).toHaveAttribute('aria-current', 'true', { timeout: 8500 });
  await expect.poll(() => page.locator('audio').evaluate(el => !el.paused)).toBeTruthy();
  await page.goBack();
  await expect(first).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('audio')).toHaveJSProperty('paused', true);
  const membership = page.locator('.comment-membership');
  await expect(membership).toContainText('50 RON o singură dată');
  await expect(membership).toContainText('Contul Free rămâne gratuit.');
  await expect(membership.getByRole('link', { name: 'Creează cont Free · gratuit' })).toBeVisible();
  const paid = membership.getByRole('link', { name: 'Activează Paid · 50 RON' });
  await expect(paid).toBeVisible();
  await expect(paid).toHaveAttribute('href', /mode=register.*#paid-option/);
  await expect(page.getByLabel('Numele tău')).toHaveCount(0);
});

test('cart remains accessible in the catalog and reader', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 });
  await page.goto('/carti/' + fixtureBook.record.id + '/cumpara');
  await page.getByRole('button', { name: 'Adaugă în coș' }).click();
  await page.getByRole('link', { name: 'Cărți', exact: true }).click();
  await expect(page.locator('header .header-cart')).toHaveAccessibleName('Coș (1)');
  await page.getByRole('link', { name: 'Citește gratuit', exact: true }).click();
  await page.locator('header .header-cart').click();
  await expect(page).toHaveURL(/\/cos\?/);
  await expect(page.locator('main')).toContainText(fixtureBook.record.title);
});

test('a translated verse leads directly to the highlighted full translation', async ({ page }) => {
  await page.goto('/?lang=ro&q=without+a+map');
  await expect(page.locator('.verse-excerpt [lang="en-US"] mark')).toHaveText('without a map');
  await page.locator('.verse-excerpt a').click();
  await expect(page.locator('.collection-verses #verse-match')).toHaveText('without a map');
});

test('phone search keeps the poem visible and opens two languages from one link', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/?lang=ro&q=labirintul');
  await expect(page.locator('.collection-verses')).toBeInViewport();
  await page.locator('.collection-titles a').first().click();
  await expect(page.locator('.results-toggle')).toBeVisible();
  expect((await page.locator('.collection-verses').boundingBox()).y).toBeLessThan(540);
  await expect(page.locator('.collection-detail .reading-tools')).toHaveCount(0);
  await page.locator('#selected-poem-title a').click();
  await page.getByLabel('Lectură bilingvă').selectOption('en-US');
  await expect(page.locator('.parallel-text [lang="en-US"]')).toContainText('labyrinth');
});

test('compact collection shows the opening lines without scrolling and keeps the selected poem accessible', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?lang=ro');
  await expect(page.locator('.reader-dialog a[href*="poem="]')).toHaveCount(0);
  await page.locator('.mobile-browse').click();
  await page.locator('.browse-poems').click();
  await page.locator('.directory-search input').fill(fixturePoems[0].title);
  const recorded = page.locator('.reader-dialog a').filter({ hasText: fixturePoems[0].title });
  const href = await recorded.getAttribute('href');
  await page.goto(href.split('#')[0]);
  const title = page.locator('#selected-poem-title');
  const text = page.locator('.collection-verses');
  await expect(title).toBeVisible();
  await expect(page.locator('.poem-actions .poem-audio-toggle')).toBeVisible();
  await expect(page.locator('.mobile-poem-art')).toBeVisible();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    const layout = await text.evaluate(async el => {
      await document.fonts.ready;
      const first = document.createRange();
      first.setStart(el.firstChild, 0);
      first.setEnd(el.firstChild, 1);
      const top = first.getBoundingClientRect().top + scrollY;
      return {
        top,
        space: innerHeight - top - 3 * parseFloat(getComputedStyle(el).lineHeight),
        width: document.documentElement.scrollWidth,
      };
    });
    expect(layout.top).toBeLessThan(400);
    expect(layout.space).toBeGreaterThan(0);
    expect(layout.width).toBe(width);
  }
  const nav = page.locator('.poem-quick-nav');
  await nav.getByRole('button', { name: 'Răsfoiește' }).click();
  const continuous = page.getByRole('checkbox', { name: 'Redare continuă' });
  await continuous.check();
  await nav.getByRole('button', { name: 'Răsfoiește' }).click();
  await expect(page.locator('.collection-sidebar')).toBeHidden();
  await nav.getByRole('button', { name: 'Răsfoiește' }).click();
  await expect(continuous).toBeChecked();
  await continuous.uncheck();

  await nav.getByRole('button', { name: 'Răsfoiește' }).click();
  const firstTitle = await title.innerText();
  await page
    .locator('.poem-quick-nav')
    .getByRole('link', { name: /Următorul/ })
    .click();
  await expect(title).not.toHaveText(firstTitle);
  await expect(page).toHaveURL(/[?&]poem=/);
  await page.goBack();
  await expect(title).toHaveText(firstTitle);
  await page.evaluate(() =>
    localStorage.setItem('poetio:poem-reading:v1', JSON.stringify({ textSize: 2, spacing: 2 })),
  );
  await page.reload();
  await expect(text).toHaveCSS('font-size', '32px');
  await title.locator('a').evaluate(el => {
    el.textContent = 'Un titlu foarte lung care trebuie să rămână lizibil pe mai multe rânduri';
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  const titleBox = await title.boundingBox();
  expect((await text.boundingBox()).y).toBeGreaterThan(titleBox.y + titleBox.height);
});
