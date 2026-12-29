import { test, expect } from './test.mjs';
import { fixturePoems, fixtureShop, OWNER_EMAIL } from './fixture.mjs';

const password = 'Poezie-lungă-2026!';
const newer = 'Primăvară cu lumină 2027!';
const credentials = async (page, email, secret, repeat = false) => {
  const form = page.locator('.reader-account form');
  if (await form.locator('[name=familyName]').count()) {
    await expect(form.locator('[name=familyName]')).toHaveAttribute('type', 'text');
    await form.getByLabel('Nume', { exact: true }).fill('Șerban-Radu');
    await form.getByLabel('Prenume', { exact: true }).fill('Ana Maria');
  }
  await form.locator('[name=email]').fill(email);
  if (await form.locator('[name=repeatEmail]').count()) await form.locator('[name=repeatEmail]').fill(email);
  await form.locator('[name=password]').fill(secret);
  if (repeat) await form.locator('[name=repeat]').fill(secret);
  await form.locator('[type=submit]').click();
};
test('phone signup imports guest favourites, second device login and sign out', async ({ page, browser, baseURL }) => {
  const email = 'Books+test_' + crypto.randomUUID().slice(0, 8) + '@example.test';
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto('/?lang=ro');
  await page.locator('#selected-poem-title a').click();
  await page.locator('.reading-tools').getByRole('button', { name: 'Salvează', exact: true }).click();
  const remaining = await page.evaluate(() => {
    const key = 'poetio:favorites:v1';
    const extra = Array.from({ length: 44 }, () => crypto.randomUUID());
    localStorage.setItem(key, JSON.stringify([...JSON.parse(localStorage.getItem(key)), ...extra]));
    return extra;
  });
  await page.locator('.reader-entry').click();
  await page.locator('.account-modes button').last().click();
  await expect(page).toHaveURL(/mode=register/);
  await expect(page.locator('.guest-favorites-import')).toContainText('40 / 45');
  await expect(page.getByLabel('Email', { exact: true })).toHaveAttribute('type', 'email');
  await expect(page.getByLabel('Repetă adresa de email')).toHaveAttribute('type', 'email');
  await expect(page.locator('.account-plan-compare')).toContainText('comentarii');
  await expect(page.locator('[name=username]')).toHaveCount(0);
  await credentials(page, 'incomplete@local', password, true);
  await expect(page.locator('.reader-account').getByRole('alert')).toContainText('email validă');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Repetă adresa de email').fill('different@example.test');
  await page.locator('[name=password]').fill(password);
  await page.locator('[name=repeat]').fill(password);
  await page.getByRole('button', { name: 'Creează cont', exact: true }).last().click();
  await expect(page.locator('.reader-account').getByRole('alert')).toContainText('nu coincid');
  for (const invalid of ['abc12', 'abcdef', '123456', 'abc12!', 'abc 12', 'x'.repeat(129)]) {
    await credentials(page, email, invalid, true);
    await expect(page.locator('.reader-account').getByRole('alert')).toContainText('12–128');
    await expect(page.locator('input[name=password]')).toHaveValue(invalid);
  }
  const registration = page.waitForRequest(
    req => req.method() === 'POST' && req.postData()?.includes('favoritesToImport'),
  );
  await credentials(page, email, password, true);
  expect((await registration).postDataJSON().favoritesToImport).toHaveLength(40);
  await expect(page).toHaveURL(/\/cont\?lang=ro$/);
  await expect(page.locator('.reader-role')).toContainText('Free');
  await expect(page.locator('.reader-account')).toContainText('Poeme salvate în cont · 1');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('poetio:favorites:v1')))).toEqual(remaining);
  await expect(page.locator('[name=otp]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await expect(page.locator('.reader-name')).toHaveText(email);
  await expect(page.locator('.reader-code code')).toHaveText(/^[0-9a-f-]{39}$/);
  expect((await page.context().cookies()).find(c => c.name === '__Host-poetio-reader')).toMatchObject({
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
  });
  await page.reload();
  await expect(page.locator('.reader-name')).toHaveText(email);
  await expect(page.locator('.reader-code')).toHaveCount(0);
  await page.goto('/?lang=ro');
  await page.locator('#selected-poem-title a').click();
  await expect(page.locator('.reading-tools').getByRole('button', { name: 'Salvat', exact: true })).toBeVisible();
  await page.goto('/?lang=ro&q=labirintul');
  await page.locator('#selected-poem-title a').click();
  await page.locator('.reading-tools').getByRole('button', { name: 'Salvează', exact: true }).click();
  await expect(page.locator('.reading-tools').getByRole('button', { name: 'Salvat', exact: true })).toBeVisible();
  const other = await browser.newPage({ baseURL });
  try {
    await other.goto('/cont?lang=ro');
    await credentials(other, email.toLowerCase(), password);
    await expect(other.locator('.reader-name')).toHaveText(email);
    await other.goto('/?lang=ro');
    await other.getByRole('button', { name: /Favorite/ }).click();
    await expect(other.getByRole('dialog')).toContainText(fixturePoems[0].title);
    await expect(other.getByRole('dialog').getByRole('link')).toHaveCount(2);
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
  await page.locator('#selected-poem-title a').click();
  await expect(page.locator('.reading-tools').getByRole('button', { name: 'Salvează', exact: true })).toBeVisible();
});
test('recovery rotates credentials and the account can be deleted', async ({ page }) => {
  const name = 'reader_' + crypto.randomUUID().slice(0, 8) + '@example.test';
  await page.goto('/cont?mode=register&lang=ro');
  await credentials(page, name, password, true);
  const code = await page.locator('.reader-code code').innerText();
  await expect(page.locator('.reader-role strong')).toHaveText('Free');
  await expect(page.locator('.reader-code code')).toHaveText(code);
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

test('payment stays blocked until the Stripe webhook is active, then links to the configured Stripe page', async ({
  page,
  request,
  baseURL,
}) => {
  const headers = { 'x-poetio-owner': OWNER_EMAIL, Origin: baseURL };
  const link = 'https://buy.stripe.com/fixtureOnly';
  const stripeSecret = 'whsec_' + crypto.randomUUID().replaceAll('-', '') + 'abcd';
  try {
    expect(
      (await request.put('/api/admin/shop', { headers, data: { ...fixtureShop, registration_url: link } })).ok(),
    ).toBe(true);
    await page.goto('/cont?mode=register&lang=ro');
    await credentials(page, 'NoStripe_' + crypto.randomUUID().slice(0, 8) + '@example.test', password, true);
    await expect(page.getByText('Plata este temporar indisponibilă.')).toBeVisible();
    await page.goto('/cont?result=cancel&lang=ro');
    await expect(page.getByText(/Plata nu a fost finalizată/)).toBeVisible();
    const unavailableReader = await (await page.request.get('/api/account')).json();
    const unavailableBuy = await page.request.post('/api/account', {
      headers: { Origin: baseURL },
      data: { action: 'buy', reference: unavailableReader.reader.reference },
    });
    expect(unavailableBuy.status()).toBe(503);

    expect(
      (
        await request.post('/api/admin/stripe', {
          headers,
          data: {
            action: 'enable',
            mode: 'live',
            secret: stripeSecret,
            url: link,
            linkId: 'plink_AccountFixture',
          },
        })
      ).ok(),
    ).toBe(true);
    await page.reload();
    await expect(page).toHaveURL(/\/cont\?result=cancel&lang=ro$/);
    await expect(page.locator('[name=otp]')).toHaveCount(0);
    const profilePay = page.getByRole('button', { name: 'Activează Paid · 50 RON' });
    await expect(page.getByText('Plată unică: 50 RON. Fără reînnoire automată.')).toBeVisible();
    await expect(page.getByText(/biblioteca exclusivă și liste audio personale/)).toBeVisible();
    await expect(profilePay).toBeVisible();
    const { reader } = await (await page.request.get('/api/account')).json();
    expect(reader.role).toBe('free');
    expect(reader.reference).toMatch(/^[a-f0-9-]{36}$/);
    await expect(page.locator('.reader-account')).not.toContainText(reader.reference);
    const checkout = link + '?client_reference_id=' + reader.reference;

    await page.context().route('https://buy.stripe.com/**', r => r.fulfill({ body: 'Stripe fixture' }));
    const [popup] = await Promise.all([page.waitForEvent('popup'), profilePay.click()]);
    await expect(popup).toHaveURL(checkout);
    await popup.close();
    await expect(page.locator('.reader-account')).toContainText('Plată în verificare');
    const automatic = page.waitForResponse(response => {
      const req = response.request();
      return (
        req.url().endsWith('/api/account') &&
        req.method() === 'POST' &&
        req.postDataJSON().action === 'checkPayment' &&
        req.frame().url().includes('result=success')
      );
    });
    await page.goto('/cont?result=success&lang=ro');
    expect(await (await automatic).json()).toEqual({ checked: false });
    await expect(profilePay).toBeDisabled();
    await page.getByRole('button', { name: 'Verifică starea' }).click();
    await expect(page.getByText(/Încă așteptăm confirmarea de la Stripe/)).toBeVisible();
    const mismatch = await page.request.post('/api/account', {
      headers: { Origin: baseURL },
      data: { action: 'checkPayment', reference: crypto.randomUUID() },
    });
    expect(mismatch.status()).toBe(401);
    const repeat = await page.request.post('/api/account', {
      headers: { Origin: baseURL },
      data: { action: 'buy', reference: reader.reference },
    });
    expect(repeat.status()).toBe(409);
    page.once('dialog', dialog => dialog.accept());
    const cancellation = page.waitForResponse(
      r =>
        r.url().endsWith('/api/account') &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON().action === 'cancel',
    );
    await page.getByText('Nu am plătit. Anulează încercarea').click();
    expect((await cancellation).status()).toBe(409);
    await expect(profilePay).toBeDisabled();
  } finally {
    await request.post('/api/admin/stripe', { headers, data: { action: 'disable', mode: 'live' } });
    expect((await request.put('/api/admin/shop', { headers, data: fixtureShop })).ok()).toBe(true);
  }
});

test('a reader can correct their email with the current password and without an email code', async ({ page }) => {
  const oldEmail = 'typo_' + crypto.randomUUID().slice(0, 8) + '@example.test';
  const correctedEmail = 'correct_' + crypto.randomUUID().slice(0, 8) + '@example.test';
  await page.goto('/cont?mode=register&lang=ro');
  await credentials(page, oldEmail, password, true);
  await page.getByRole('button', { name: 'Am salvat codul' }).click();
  await page.getByRole('button', { name: 'Schimbă adresa de email' }).click();
  await page.locator('[name=newEmail]').fill(correctedEmail);
  await page.locator('[name=repeatEmail]').fill(correctedEmail);
  await page.locator('[name=password]').fill(password);
  await page.locator('.reader-account form [type=submit]').click();
  await expect(page.locator('.reader-name')).toHaveText(correctedEmail);
  await expect(page.locator('[name=otp]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Deconectare' }).click();
  await credentials(page, correctedEmail, password);
  await expect(page.locator('.reader-name')).toHaveText(correctedEmail);
});
test('only the configured owner can confirm a payment and return a reader to Free', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = 'Reader_' + crypto.randomUUID().slice(0, 8) + '@example.test';
  await page.goto('/cont?mode=register&lang=ro');
  await credentials(page, email, password, true);
  await expect(page.locator('.reader-role strong')).toHaveText('Free');
  const me = await (await page.request.get('/api/account')).json();
  const reference = me.reader.reference;
  const api = '/api/admin/readers';
  const headers = { 'x-poetio-owner': OWNER_EMAIL, Origin: baseURL };
  const data = { id: reference, role: 'paid', paidAt: null };
  expect((await page.request.get(api)).status()).toBe(401);
  expect((await page.request.put(api, { headers: { Origin: baseURL }, data })).status()).toBe(401);
  expect(
    (await page.request.put(api, { headers: { ...headers, 'x-poetio-owner': 'someone@example.test' }, data })).status(),
  ).toBe(403);
  expect(
    (await page.request.put(api, { headers: { ...headers, Origin: 'https://outside.test' }, data })).status(),
  ).toBe(403);
  expect((await page.request.put(api, { headers, data: { ...data, role: 'admin' } })).status()).toBe(400);
  const admin = await browser.newPage({
    baseURL,
    extraHTTPHeaders: { 'x-poetio-owner': OWNER_EMAIL },
    viewport: { width: 360, height: 800 },
  });
  try {
    await admin.goto('/admin/conturi');
    await expect(admin.locator('.admin-heading')).toContainText('Admin · ' + OWNER_EMAIL);
    await admin.getByRole('searchbox').fill(email.toUpperCase());
    const search = admin.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/admin/readers'));
    await admin.getByRole('button', { name: 'Caută' }).click();
    expect((await search).postDataJSON().q).toBe(email.toUpperCase());
    await expect(admin.locator('.shop-admin-card')).toHaveCount(1);
    await admin.getByRole('searchbox').fill(reference);
    await admin.getByRole('button', { name: 'Caută' }).click();
    const row = admin.locator('.shop-admin-card').filter({ hasText: email });
    await expect(row).toContainText('Ana Maria');
    await expect(row).not.toContainText(reference);
    await expect(admin.locator('.shop-admin-card')).toHaveCount(1);
    await row.getByText('Activează Paid').click();
    await row.getByText('Confirmă plata').click();
    await expect(row.locator('.shop-admin-badge')).toHaveText('Paid');
    expect((await page.request.put(api, { headers, data })).status()).toBe(409);
    const ledger = await (await page.request.get('/api/account?payments=1')).json();
    expect(ledger.payments).toMatchObject([{ source: 'manual', amount: 5000 }]);
    await page.reload();
    await expect(page.locator('.reader-role strong')).toHaveText('Paid');
    await expect(page.getByText('Plata a fost confirmată.')).toBeVisible();
    expect((await page.request.get(api)).status()).toBe(401);
    await page.getByRole('button', { name: 'Deconectare' }).click();
    await credentials(page, email, password);
    await expect(page.locator('.reader-role strong')).toHaveText('Paid');
    await row.getByText('Treci la Free').click();
    await row.getByText('Confirmă schimbarea').click();
    await expect(row.locator('.shop-admin-badge')).toHaveText('Free');
    await page.reload();
    await expect(page.locator('.reader-role strong')).toHaveText('Free');
  } finally {
    await admin.close();
  }
});
