import { createHmac, randomBytes } from 'node:crypto';
import { test, expect } from './test.mjs';
import { fixtureShop, OWNER_EMAIL } from './fixture.mjs';

test('Stripe simulation, authenticated test and live events, duplicate delivery and revocation', async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  const admin = await browser.newPage({
    baseURL,
    extraHTTPHeaders: { 'x-poetio-owner': OWNER_EMAIL },
    viewport: { width: 360, height: 800 },
  });
  const headers = { 'x-poetio-owner': OWNER_EMAIL, Origin: baseURL };
  const api = '/api/admin/stripe';
  const change = data => request.post(api, { headers, data });
  const state = async mode => (await request.get(api + '?mode=' + mode, { headers })).json();
  const link = 'https://buy.stripe.com/fixtureLive';
  const key = () => 'whsec_' + randomBytes(20).toString('hex');
  const live = key(),
    sandbox = key();
  const enable = { action: 'enable', mode: 'live', secret: live, url: link, linkId: 'plink_RealFixture' };
  const id = () => randomBytes(14).toString('hex');
  const post = async (mode, event, secret = live, age = 0) => {
    const t = Math.floor(Date.now() / 1000) - age;
    const data = JSON.stringify(event, null, 2);
    const digest = createHmac('sha256', secret)
      .update(t + '.' + data)
      .digest('hex');
    return (
      await request.post('/api/stripe/webhook/' + mode, {
        data,
        headers: { 'content-type': 'application/json', 'stripe-signature': 't=' + t + ',v1=bad,v1=' + digest },
      })
    ).status();
  };
  try {
    expect((await request.get(api + '?mode=live')).status()).toBe(401);
    expect((await request.post(api, { data: enable })).status()).toBe(401);
    expect(
      (await request.post(api, { headers: { ...headers, Origin: 'https://outside.test' }, data: enable })).status(),
    ).toBe(403);
    expect(
      (await request.put('/api/admin/shop', { headers, data: { ...fixtureShop, registration_url: link } })).ok(),
    ).toBeTruthy();
    await admin.goto('/admin/conturi');
    const panel = admin.locator('#stripe');
    await panel.getByRole('button', { name: 'TEST', exact: true }).click();
    await panel.getByText('Începe un test nou').click();
    await expect(panel.locator('.stripe-trial')).toContainText('Free');
    await panel.getByText('Simulează local 50 RON').click();
    await expect(panel.locator('.stripe-trial')).toContainText('Paid');
    await expect(panel.locator('article').first()).toContainText('Simulare locală');
    await panel.getByText('Configurează Stripe TEST').click();
    await expect(panel.getByLabel('Adresă webhook')).toHaveValue('https://poetio.cloud/api/stripe/webhook/test');
    expect(await admin.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
    expect((await change({ ...enable, mode: 'test' })).status()).toBe(400);
    await panel.getByLabel('Link de plată TEST').fill('https://buy.stripe.com/test_sandbox');
    await panel.getByLabel('ID Payment Link').fill('plink_TestFixture');
    await panel.getByLabel(/Secret de semnare/).fill(sandbox);
    await panel.getByRole('button', { name: 'Salvează și activează TEST' }).click();
    await expect(panel).toContainText('Webhook activ');
    await panel.getByText('Începe un test nou').click();
    await expect(panel.getByText('Plătește în Stripe TEST')).toBeVisible();
    const info = await state('test');
    expect(JSON.stringify(info)).not.toContain(sandbox);
    const verificationKey = 'rk_live_' + randomBytes(20).toString('hex');
    expect((await change({ ...enable, verificationKey })).ok()).toBeTruthy();
    const settings = await state('live');
    expect(settings.verification).toBe(true);
    expect(settings.direct).toBe(false);
    expect(JSON.stringify(settings)).not.toContain(verificationKey);
    expect((await change({ ...enable, removeVerificationKey: true })).ok()).toBeTruthy();
    expect(JSON.stringify(await state('live'))).not.toContain(live);
    const email = id() + '@example.test';
    // The fixture server shares its registration quota across spec files.
    const registration = await page.request.post('/api/account', {
      headers: { Origin: baseURL, 'x-real-ip': '192.0.2.87' },
      data: {
        action: 'register',
        familyName: 'Poet',
        givenName: 'Ana',
        email,
        repeatEmail: email,
        password: 'Versuri-lungi-2026!',
      },
    });
    expect(registration.status()).toBe(200);
    const reader = (await registration.json()).reader;
    await page.goto('/cont/plata?lang=ro');
    await expect(page).toHaveURL(/\/cont\?lang=ro$/);
    await expect(page.getByRole('button', { name: 'Activează Paid · 50 RON' })).toBeVisible();
    const account = async () => (await page.request.get('/api/account?payments=1')).json();
    const session = {
      object: 'checkout.session',
      id: 'cs_live_' + id(),
      livemode: true,
      mode: 'payment',
      currency: 'ron',
      amount_total: 5000,
      payment_link: enable.linkId,
      payment_status: 'paid',
      payment_intent: 'pi_' + id(),
      client_reference_id: reader.reference,
    };
    const event = (fields = {}, props = {}) => ({
      object: 'event',
      id: 'evt_' + id(),
      livemode: true,
      type: 'checkout.session.completed',
      data: { object: { ...session, ...fields } },
      ...props,
    });
    const trial = event(
      {
        livemode: false,
        id: 'cs_test_' + id(),
        payment_link: 'plink_TestFixture',
        client_reference_id: info.trial.reference,
      },
      { livemode: false },
    );
    expect(await post('test', trial, sandbox)).toBe(200);
    expect((await state('test')).trial.paidAt).toBeGreaterThan(0);
    expect(await post('live', trial)).toBe(400);
    expect(await post('live', event(), sandbox)).toBe(400);
    expect(await post('live', event(), live, 360)).toBe(400);
    expect(await post('live', event({ currency: 'eur' }))).toBe(400);
    expect(await post('live', event({ amount_total: 50 }))).toBe(400);
    expect(await post('live', event({ client_reference_id: crypto.randomUUID() }))).toBe(400);
    expect(await post('live', event({ payment_link: 'plink_other' }))).toBe(200);
    expect(await post('live', event({ payment_status: 'unpaid' }))).toBe(200);
    expect((await state('live')).rows.some(row => row.email === email)).toBe(false);
    expect((await account()).reader.role).toBe('free');
    await page.goto('/cont?result=success&lang=ro');
    await expect(page.getByText(/Stripe a trimis plata spre confirmare/)).toBeVisible();
    const settled = event({}, { type: 'checkout.session.async_payment_succeeded' });
    expect(await post('live', settled)).toBe(200);
    expect(await post('live', settled)).toBe(200);
    expect(await post('live', event())).toBe(200);
    const result = await account();
    expect(result.reader.role).toBe('paid');
    expect(result.payments).toHaveLength(1);
    expect((await state('live')).rows.filter(row => row.email === email)).toHaveLength(1);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.locator('.reader-role strong')).toHaveText('Paid');
    await expect(page.locator('.reader-account')).toContainText('Plata a fost confirmată.');
    await page.getByText('Istoricul plăților').click();
    await expect(page.locator('.reader-account details')).toContainText('50 RON');
    const refund = (refundId, amount, status) => ({
      object: 'event',
      id: 'evt_' + id(),
      livemode: true,
      type: status === 'failed' ? 'refund.failed' : 'refund.updated',
      data: {
        object: {
          object: 'refund',
          id: refundId,
          payment_intent: session.payment_intent,
          amount,
          currency: 'ron',
          status,
        },
      },
    });
    const first = 're_' + id();
    const rest = 're_' + id();
    expect(await post('live', refund(first, 1200, 'succeeded'))).toBe(200);
    expect(await post('live', refund(rest, 3800, 'pending'))).toBe(200);
    const charge = event(
      { object: 'charge', id: 'ch_' + id(), amount: 5000, amount_refunded: 5000 },
      { type: 'charge.refunded' },
    );
    expect(await post('live', charge)).toBe(200);
    expect((await account()).reader.role).toBe('paid');
    expect((await account()).payments[0].refunded).toBe(1200);
    expect(await post('live', refund(rest, 3800, 'failed'))).toBe(200);
    expect((await account()).reader.role).toBe('paid');
    const whole = refund('re_' + id(), 3800, 'succeeded');
    expect(await post('live', whole)).toBe(200);
    expect((await account()).reader.role).toBe('free');
    const readers = (await (await request.get('/api/admin/readers', { headers })).json()).readers;
    const paidAt = readers.find(r => r.id === reader.reference).paidAt;
    expect(paidAt).toBeNull();
    expect(await post('live', settled)).toBe(200);
    expect((await account()).reader.role).toBe('free');
    expect((await request.put('/api/admin/shop', { headers, data: fixtureShop })).ok()).toBeTruthy();
    expect(await post('live', event())).toBe(503);
  } finally {
    await admin.close();
    for (const mode of ['live', 'test']) await change({ mode, action: 'disable' });
    await request.put('/api/admin/shop', { headers, data: fixtureShop });
  }
});
