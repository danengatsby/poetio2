import { test, expect } from './test.mjs';
import { fixturePoems } from './fixture.mjs';

const password = 'Poezie în lumina lunii 37';
const newer = 'Pagini dintr-o carte albastră';
const credentials = async (page, username, secret, repeat = false) => {
  const form = page.locator('.reader-account form');
  await form.locator('[name=username]').fill(username);
  await form.locator('[name=password]').fill(secret);
  if (repeat) await form.locator('[name=repeat]').fill(secret);
  await form.locator('[type=submit]').click();
};
test('phone signup, isolated guest favourites, second device login and sign out', async ({
  page,
  browser,
  baseURL,
}) => {
  const username = 'Cărți_' + crypto.randomUUID().slice(0, 8);
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto('/?lang=ro');
  const poem = page.locator('#selected-poem');
  await poem.getByRole('button', { name: 'Salvează', exact: true }).click();
  await page.locator('.reader-entry').click();
  await page.locator('.account-modes button').last().click();
  await expect(page).toHaveURL(/mode=register/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await credentials(page, username, 'abc', true);
  await expect(page.locator('.reader-account').getByRole('alert')).toContainText('15');
  await credentials(page, username, password, true);
  await expect(page.locator('.reader-name')).toHaveText(username);
  await expect(page.locator('.reader-code code')).toHaveText(/^[0-9a-f-]{39}$/);
  expect((await page.context().cookies()).find(c => c.name === '__Host-poetio-reader')).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });
  await page.reload();
  await expect(page.locator('.reader-name')).toHaveText(username);
  await expect(page.locator('.reader-code')).toHaveCount(0);
  await page.goto('/?lang=ro');
  await expect(poem.getByRole('button', { name: 'Salvează', exact: true })).toBeVisible();
  await page.goto('/?lang=ro&q=labirintul');
  await poem.getByRole('button', { name: 'Salvează', exact: true }).click();
  await expect(poem.getByRole('button', { name: 'Salvat', exact: true })).toBeVisible();
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto('/cont?lang=ro');
    await credentials(other, username.toLowerCase(), password);
    await expect(other.locator('.reader-name')).toHaveText(username);
    await other.goto('/?lang=ro');
    await other.getByRole('button', { name: /Favorite/ }).click();
    await expect(other.getByRole('dialog').getByRole('link')).toHaveText(fixturePoems[0].title);
    await other.keyboard.press('Escape');
    await other.locator('.site-options summary').click();
    await expect(other.locator('.admin-entry')).toHaveCount(0);
  } finally {
    await other.close();
  }
  await page.goto('/cont?lang=ro');
  await page.getByRole('button', { name: 'Deconectare' }).click();
  await expect(page.locator('.reader-name')).toHaveCount(0);
  await page.goto('/?lang=ro');
  await expect(poem.getByRole('button', { name: 'Salvat', exact: true })).toBeVisible();
});
test('recovery rotates credentials and the account can be deleted', async ({ page }) => {
  const name = 'reader_' + crypto.randomUUID().slice(0, 8);
  await page.goto('/cont?mode=register&lang=ro');
  await credentials(page, name, password, true);
  const code = await page.locator('.reader-code code').innerText();
  await page.getByRole('button', { name: 'Deconectare' }).click();
  await page.getByRole('button', { name: 'Ai uitat parola?' }).click();
  await page.locator('[name=code]').fill(code);
  await credentials(page, name, newer, true);
  await expect(page.locator('.reader-code code')).not.toHaveText(code);
  await page.getByRole('button', { name: 'Am salvat codul' }).click();
  await page.getByRole('button', { name: 'Șterge contul' }).click();
  await page.locator('[name=password]').fill(newer);
  await page.locator('.reader-account form [type=submit]').click();
  await expect(page.getByRole('status')).toContainText('șters');
  await credentials(page, name, newer);
  await expect(page.locator('.reader-account').getByRole('alert')).toBeVisible();
});
test('account API rejects cross-site and non JSON mutations', async ({ request, baseURL }) => {
  expect(
    (
      await request.post('/api/account', { headers: { Origin: 'https://other.invalid' }, data: { action: 'logout' } })
    ).status(),
  ).toBe(403);
  expect((await request.post('/api/account', { headers: { Origin: baseURL }, data: 'logout' })).status()).toBe(415);
  const response = await request.get('/api/account');
  expect(response.headers()['cache-control']).toContain('no-store');
  expect(await response.json()).toEqual({ reader: null });
});
