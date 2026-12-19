import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { tsImport } from 'tsx/esm/api';
import { migrate } from '../scripts/migrate.mjs';
import { openDatabase } from '../server/vps-storage.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';

const [
  { issueCode, emailCode },
  { accountAction, sessionCookie },
  { newGift, grant, requireMember, library, editLibrary },
  { checkout, manualRefund },
  { changeStripe, stripeWebhook },
  { conversionStats },
] = await Promise.all([
  tsImport('../db/reader-codes.ts', import.meta.url),
  tsImport('../db/readers.ts', import.meta.url),
  tsImport('../db/membership.ts', import.meta.url),
  tsImport('../db/checkout.ts', import.meta.url),
  tsImport('../db/stripe.ts', import.meta.url),
  tsImport('../db/conversion.ts', import.meta.url),
]);
test('email recovery codes, Paid entitlements, exclusive library and personal playlists without email verification', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'poetio-membership-'));
  const file = join(dir, 'db.sqlite3');
  await migrate(file, { create: true });
  const db = openDatabase(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.POETIO_EMAIL_CODE_KEY = randomBytes(32).toString('hex');
  const signup = await accountAction(
    db,
    {
      action: 'register',
      familyName: 'Cititor',
      givenName: 'Ana',
      email: 'member@example.test',
      repeatEmail: 'member@example.test',
      password: 'Versuri-lungi-2026!',
    },
    null,
    '192.0.2.1',
  );
  const id = signup.reader.reference;
  assert.equal((await conversionStats(db)).signup.total, 1);
  let codes = (
    await db.prepare('SELECT id,purpose,created,attempts FROM reader_codes WHERE reader_id=?').bind(id).all()
  ).results;
  assert.equal(codes.length, 0);
  const request = new Request('https://poetio.cloud/api/poems/test/comments', {
    headers: { cookie: sessionCookie(signup.token) },
  });
  await assert.rejects(requireMember(db, request), { status: 403 });
  const gift = await newGift(db);
  await grant(db, id, gift);
  await requireMember(db, request);
  await assert.rejects(grant(db, id, gift), { status: 409 });
  await db
    .prepare(
      "INSERT INTO reader_library(id,kind,title,author,body,created) VALUES('private-1','poem','Poem exclusiv','Poet','Text integral',?)",
    )
    .bind(Date.now())
    .run();
  assert.equal((await library(db, id)).works[0].title, 'Poem exclusiv');
  assert.equal((await editLibrary(db, { action: 'read', id: 'private-1' })).body, 'Text integral');
  const audio = 'audio-member-test';
  await db
    .prepare('INSERT INTO poem_audio VALUES(?,?,?,?,?,?,?,?)')
    .bind(audio, 'member.ogg', 'member.ogg', 'audio/ogg', 10, 'a'.repeat(64), 'owner@example.test', Date.now())
    .run();
  await db
    .prepare(
      "INSERT INTO poems(id,title,author,content,source_language,audio_ro_id,revision,created_at,updated_at) VALUES('audio-poem','Audio poem','Poet','Text','ro',?,1,?,?)",
    )
    .bind(audio, Date.now(), Date.now())
    .run();
  await editLibrary(db, { action: 'add', list: 'Poezii', audio }, id);
  assert.equal((await library(db, id)).saved.length, 1);
  await editLibrary(db, { action: 'remove', seq: (await library(db, id)).saved[0].seq }, id);
  assert.equal((await library(db, id)).saved.length, 0);
  await db.prepare('UPDATE readers SET paid_at=NULL WHERE id=?').bind(id).run();
  await issueCode(db, id, 'reset', Date.now()).run();
  codes = (await db.prepare("SELECT id FROM reader_codes WHERE reader_id=? AND purpose='reset'").bind(id).all())
    .results;
  const code = emailCode(codes.at(-1).id);
  await accountAction(
    db,
    { action: 'recover', email: 'member@example.test', code, password: 'Schimbare-lungă-2027!' },
    null,
    '192.0.2.1',
  );
  assert.equal((await db.prepare('SELECT verified_at FROM readers WHERE id=?').bind(id).first()).verified_at > 0, true);
  delete process.env.POETIO_EMAIL_CODE_KEY;
});

test('one checkout per account, fixed price, retry idempotency, cancellation and Stripe refund', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'poetio-checkout-'));
  const file = join(dir, 'db.sqlite3');
  await migrate(file, { create: true });
  const db = openDatabase(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.POETIO_STRIPE_CONFIG_KEY = randomBytes(32).toString('hex');
  const id = randomUUID(),
    key = 'rk_live_' + randomBytes(20).toString('hex');
  await db
    .prepare("INSERT INTO readers(id,username,name_key,password_hash,recovery_hash,created_at) VALUES(?,?,?,'x','x',?)")
    .bind(id, 'buyer@example.test', 'buyer@example.test', Date.now())
    .run();
  await db
    .prepare("INSERT INTO shop_settings(key,value) VALUES ('registration_url','https://buy.stripe.com/fixture')")
    .run();
  await assert.rejects(checkout(db, id, 'buy'), { status: 503 });
  const secret = 'whsec_' + randomBytes(20).toString('hex');
  await changeStripe(db, {
    action: 'enable',
    mode: 'live',
    url: 'https://buy.stripe.com/fixture',
    linkId: 'plink_Fixture',
    secret,
    apiKey: key,
  });
  let creates = 0,
    expires = 0,
    refunds = 0,
    lastBody = '';
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === 'https://api.stripe.com/v1/checkout/sessions' && init.method === 'POST') {
      creates++;
      lastBody = String(init.body);
      return Response.json({
        id: 'cs_live_session' + creates,
        url: 'https://checkout.stripe.com/c/pay/cs_live_session' + creates,
        status: 'open',
      });
    }
    if (url.endsWith('/cs_live_session1') || url.endsWith('/cs_live_session2'))
      return Response.json({ id: url.split('/').at(-1), status: 'open' });
    if (url.endsWith('/cs_live_session1/expire')) {
      expires++;
      return Response.json({ status: 'expired' });
    }
    if (url === 'https://api.stripe.com/v1/refunds') {
      refunds++;
      assert.equal(init.headers.Authorization, 'Bearer ' + key);
      assert.equal(new URLSearchParams(init.body).get('amount'), '5000');
      return Response.json({ id: 're_mock', payment_intent: 'pi_mock', amount: 5000, status: 'succeeded' });
    }
    throw new Error('Unexpected mocked Stripe request ' + url);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const first = await checkout(db, id, 'buy');
  assert.match(first.url, /checkout.stripe.com/);
  assert.equal(creates, 1);
  assert.equal(new URLSearchParams(lastBody).get('line_items[0][price_data][unit_amount]'), '5000');
  assert.equal(new URLSearchParams(lastBody).get('line_items[0][price_data][currency]'), 'ron');
  assert.deepEqual(await checkout(db, id, 'buy'), first);
  assert.equal(creates, 1);
  await checkout(db, id, 'cancel');
  assert.equal((await conversionStats(db)).checkout_abandoned.total, 1);
  assert.equal(expires, 1);
  const second = await checkout(db, id, 'buy');
  assert.notEqual(second.url, first.url);
  assert.equal(creates, 2);
  const attempt = await db.prepare('SELECT id FROM checkouts WHERE reader_id=?').bind(id).first();
  const event = {
    id: 'evt_direct',
    object: 'event',
    livemode: true,
    type: 'checkout.session.completed',
    data: {
      object: {
        id: 'cs_live_session2',
        object: 'checkout.session',
        livemode: true,
        mode: 'payment',
        currency: 'ron',
        amount_total: 5000,
        payment_status: 'paid',
        client_reference_id: id,
        payment_intent: 'pi_mock',
        metadata: { poetio_checkout: attempt.id },
      },
    },
  };
  const time = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(event);
  const signature = createHmac('sha256', secret)
    .update(time + '.' + body)
    .digest('hex');
  await stripeWebhook(
    db,
    new Request('https://poetio.cloud/api/stripe/webhook/live', {
      method: 'POST',
      body,
      headers: { 'stripe-signature': 't=' + time + ',v1=' + signature },
    }),
    'live',
  );
  assert.equal((await conversionStats(db)).checkout_started.total, 2);
  assert.equal((await conversionStats(db)).payment_confirmed.total, 1);
  assert.ok((await db.prepare('SELECT paid_at FROM readers WHERE id=?').bind(id).first()).paid_at);
  const row = await db.prepare("SELECT seq FROM stripe_payments WHERE event_id='evt_direct'").first();
  await manualRefund(db, row.seq);
  assert.equal((await conversionStats(db)).payment_refunded.total, 1);
  assert.equal(refunds, 1);
  assert.equal((await db.prepare('SELECT paid_at FROM readers WHERE id=?').bind(id).first()).paid_at, null);
  assert.equal(
    (await db.prepare('SELECT refunded FROM stripe_payments WHERE seq=?').bind(row.seq).first()).refunded,
    5000,
  );
  await assert.rejects(manualRefund(db, row.seq), { status: 409 });
  assert.equal(refunds, 1);
});

async function stripeFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'poetio-stripe-'));
  const file = join(dir, 'db.sqlite3');
  await migrate(file, { create: true });
  const db = openDatabase(file);
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error('Unexpected Stripe call');
  };
  t.after(() => {
    globalThis.fetch = original;
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const reader = randomUUID(),
    secret = 'whsec_' + randomBytes(20).toString('hex');
  process.env.POETIO_STRIPE_CONFIG_KEY = randomBytes(32).toString('hex');
  await db
    .prepare(
      "INSERT INTO readers(id,username,name_key,password_hash,recovery_hash,created_at) VALUES(?,'test@example.test','test@example.test','x','x',1)",
    )
    .bind(reader)
    .run();
  const url = 'https://buy.stripe.com/fixture';
  await db.prepare("INSERT INTO shop_settings(key,value) VALUES ('registration_url',?)").bind(url).run();
  await changeStripe(db, {
    action: 'enable',
    mode: 'live',
    linkId: 'plink_Fixture',
    url,
    secret,
    apiKey: 'rk_live_' + randomBytes(20).toString('hex'),
  });
  const post = async (type, object) => {
    const body = JSON.stringify({
      id: 'evt_' + randomBytes(12).toString('hex'),
      type,
      object: 'event',
      livemode: true,
      data: { object },
    });
    const time = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', secret)
      .update(time + '.' + body)
      .digest('hex');
    await stripeWebhook(
      db,
      new Request('https://localhost/', {
        method: 'POST',
        body,
        headers: { 'stripe-signature': 't=' + time + ',v1=' + signature },
      }),
      'live',
    );
  };
  const payment = {
    id: 'cs_live_session',
    object: 'checkout.session',
    client_reference_id: reader,
    mode: 'payment',
    livemode: true,
    payment_intent: 'pi_mock',
    payment_status: 'paid',
    status: 'complete',
    currency: 'ron',
    amount_total: 5000,
    payment_link: 'plink_Fixture',
  };
  const state = () =>
    db.prepare('SELECT paid_at,state,session FROM readers r LEFT JOIN checkouts c ON r.id=c.reader_id').first();
  const balance = async () =>
    (await db.prepare("SELECT refunded FROM stripe_payments WHERE intent='pi_mock'").first()).refunded;
  const lost = async (hours = 25) => {
    globalThis.fetch = async () => {
      throw new Error('lost response');
    };
    await assert.rejects(checkout(db, reader, 'buy'), /lost response/);
    await db
      .prepare('UPDATE checkouts SET created=?')
      .bind(Date.now() - hours * 3600000)
      .run();
    const { id } = await db.prepare('SELECT id FROM checkouts').first();
    return { ...payment, payment_link: null, metadata: { poetio_checkout: id } };
  };
  return { db, reader, post, payment, state, balance, lost };
}

const refundItem = (status, id = 're_full', amount = 5000) => ({
  id,
  amount,
  status,
  payment_intent: 'pi_mock',
  object: 'refund',
  currency: 'ron',
});
test('pending, failed, canceled and malformed manual refunds preserve Paid and retry safely', async t => {
  const { db, post, payment, state, balance } = await stripeFixture(t);
  await post('checkout.session.completed', payment);
  const paid = (await state()).paid_at;
  const keys = [];
  let response = refundItem('pending');
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.stripe.com/v1/refunds');
    keys.push(options.headers['Idempotency-Key']);
    return Response.json(response);
  };
  assert.equal(await manualRefund(db, 1), 'pending');
  await assert.rejects(manualRefund(db, 1), { status: 409 });
  assert.equal(keys.length, 1);
  await post('refund.failed', refundItem('failed'));
  await post('refund.updated', refundItem('succeeded'));
  response = refundItem('canceled', 're_canceled');
  await assert.rejects(manualRefund(db, 1), { status: 409 });
  response = refundItem('failed', 're_failed');
  await assert.rejects(manualRefund(db, 1), { status: 409 });
  response = refundItem(undefined, 're_unknown');
  await assert.rejects(manualRefund(db, 1), { status: 503 });
  assert.equal((await state()).paid_at, paid);
  assert.equal(await balance(), 0);
  assert.equal((await conversionStats(db)).payment_refunded.total, 0);
  response = refundItem('requires_action', 're_next');
  assert.equal(await manualRefund(db, 1), 'requires_action');
  assert.notEqual(keys[0], keys[1]);
  assert.equal(keys[3], keys[4]);
  assert.equal((await state()).paid_at, paid);
  await post('refund.updated', refundItem('succeeded', 're_next'));
  assert.equal((await state()).paid_at, null);
  assert.equal(await balance(), 5000);
});

test('partial refunds, duplicate and late events and charge totals never revoke access prematurely', async t => {
  const { db, post, payment, state, balance } = await stripeFixture(t);
  await post('checkout.session.completed', payment);
  const paid = (await state()).paid_at;
  const partial = refundItem('succeeded', 're_partial', 1200);
  const other = refundItem('pending', 're_other', 3800);
  await post('refund.created', partial);
  await post('refund.updated', partial);
  globalThis.fetch = async url => {
    assert.equal(new URL(url).searchParams.get('payment_intent'), 'pi_mock');
    return Response.json({ object: 'list', has_more: false, data: [other, partial] });
  };
  await post('charge.refunded', {
    object: 'charge',
    livemode: true,
    currency: 'ron',
    amount: 5000,
    amount_refunded: 5000,
    payment_intent: 'pi_mock',
  });
  assert.equal(await balance(), 1200);
  assert.equal((await state()).paid_at, paid);
  await post('refund.updated', { ...other, status: 'succeeded' });
  await post('refund.created', other);
  assert.equal((await state()).paid_at, null);
  assert.equal(await balance(), 5000);
  assert.equal((await conversionStats(db)).payment_refunded.total, 1);
  await post('refund.failed', { ...other, status: 'failed' });
  assert.equal((await state()).paid_at, paid);
  assert.equal(await balance(), 1200);
  await db.prepare('UPDATE readers SET paid_at=NULL').run();
  await post('refund.failed', { ...other, status: 'failed' });
  assert.equal((await state()).paid_at, null);
});

test('refund received before payment is applied atomically and replay does not revoke a newer grant', async t => {
  const { db, post, payment, state, balance } = await stripeFixture(t);
  await post('refund.created', refundItem('succeeded'));
  await post('checkout.session.completed', payment);
  assert.equal(await balance(), 5000);
  assert.equal((await state()).paid_at, null);
  await db.prepare('UPDATE readers SET paid_at=42').run();
  await post('refund.updated', refundItem('succeeded'));
  await post('refund.failed', refundItem('failed'));
  assert.equal((await state()).paid_at, 42);
});

const list = (data = [], has_more = false) => Response.json({ object: 'list', data, has_more });
const openSession = {
  id: 'cs_live_open',
  url: 'https://checkout.stripe.com/c/pay/cs_live_open',
  status: 'open',
  payment_status: 'unpaid',
};
test('creation retries use the original key before 24h and rotate only after complete reconciliation', async t => {
  const { db, reader, lost, state } = await stripeFixture(t);
  const attempt = await lost(1);
  const keys = [];
  globalThis.fetch = async (url, init) => {
    if (init.method === 'GET') return list();
    keys.push(init.headers['Idempotency-Key']);
    if (keys.length === 1) throw new Error('lost again');
    return Response.json(openSession);
  };
  await assert.rejects(checkout(db, reader, 'buy'), /lost again/);
  assert.equal(keys[0], attempt.metadata.poetio_checkout);
  await db
    .prepare('UPDATE checkouts SET created=?')
    .bind(Date.now() - 86400000)
    .run();
  const calls = await Promise.allSettled([checkout(db, reader, 'buy'), checkout(db, reader, 'buy')]);
  assert.equal(calls.filter(c => c.status === 'fulfilled').length, 1);
  assert.equal(keys.length, 2);
  assert.notEqual(keys[0], keys[1]);
  assert.equal((await state()).state, 'pending');
});
test('recovery checks all pages, fails closed on uncertain Stripe results and resumes an open session', async t => {
  const { reader, db, lost, state } = await stripeFixture(t);
  const attempt = await lost();
  for (const response of [
    new Response(null, { status: 503 }),
    list([], true),
    list([{ ...attempt, currency: 'eur' }]),
    list([attempt, attempt]),
  ]) {
    globalThis.fetch = async () => response;
    await assert.rejects(checkout(db, reader, 'buy'), { status: 503 });
    assert.equal((await state()).state, 'creating');
  }
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'GET');
    const query = new URL(url).searchParams;
    return query.has('starting_after')
      ? list([{ ...attempt, ...openSession }])
      : list([{ ...attempt, client_reference_id: randomUUID(), metadata: {} }], true);
  };
  assert.deepEqual(await checkout(db, reader, 'buy'), { url: openSession.url });
  assert.equal((await state()).session, openSession.id);
});
test('a stale attempt with an expired session can be canceled and restarted', async t => {
  const { reader, db, lost, state } = await stripeFixture(t);
  const attempt = await lost();
  globalThis.fetch = async (url, init) =>
    init.method === 'GET'
      ? list([{ ...attempt, status: 'expired', payment_status: 'unpaid' }])
      : Response.json(openSession);
  await checkout(db, reader, 'cancel');
  assert.equal((await state()).state, 'cancelled');
  assert.deepEqual(await checkout(db, reader, 'buy'), { url: openSession.url });
});
test('recovery of a paid session settles once even if the webhook arrives late', async t => {
  const { reader, db, lost, state, post } = await stripeFixture(t);
  const attempt = await lost();
  globalThis.fetch = async (url, init) => {
    assert.equal(init.method, 'GET');
    return list([attempt]);
  };
  assert.deepEqual(await checkout(db, reader, 'buy'), { confirmed: true });
  await post('checkout.session.completed', attempt);
  assert.ok((await state()).paid_at);
  assert.equal((await state()).state, 'confirmed');
  assert.equal((await conversionStats(db)).payment_confirmed.total, 1);
  await post('refund.created', refundItem('succeeded'));
  assert.equal((await state()).state, 'refunded');
  await post('refund.failed', refundItem('failed'));
  assert.equal((await state()).state, 'confirmed');
  assert.ok((await state()).paid_at);
});
test('a processing session blocks a second charge and accepts its eventual signed confirmation', async t => {
  const { reader, db, lost, state, post } = await stripeFixture(t);
  const attempt = await lost();
  globalThis.fetch = async () => list([{ ...attempt, payment_status: 'unpaid' }]);
  await assert.rejects(checkout(db, reader, 'buy'), { status: 409 });
  assert.equal((await state()).state, 'processing');
  await post('checkout.session.async_payment_succeeded', attempt);
  assert.equal((await state()).state, 'confirmed');
});
test('a signed webhook can resolve creation even when the response was lost', async t => {
  const { lost, state, post } = await stripeFixture(t);
  const attempt = await lost();
  await post('checkout.session.completed', attempt);
  assert.equal((await state()).state, 'confirmed');
  assert.ok((await state()).paid_at);
});

test('canceling an open recovered session requires Stripe to acknowledge expiration', async t => {
  const { db, reader, lost, state } = await stripeFixture(t);
  const attempt = await lost();
  let expired = false;
  globalThis.fetch = async (url, init) => {
    if (init.method === 'GET') return list([{ ...attempt, ...openSession }]);
    assert.match(url, /\/cs_live_open\/expire$/);
    return Response.json({ status: expired ? 'expired' : 'complete' });
  };
  await assert.rejects(checkout(db, reader, 'cancel'), { status: 409 });
  assert.equal((await state()).state, 'creating');
  expired = true;
  await checkout(db, reader, 'cancel');
  assert.equal((await state()).state, 'cancelled');
});
test('failed recovery never falls back to a public payment link or closes an ambiguous attempt', async t => {
  const { db, reader, lost, state } = await stripeFixture(t);
  const attempt = await lost();
  globalThis.fetch = async () => list([{ ...attempt, metadata: {} }]);
  await assert.rejects(checkout(db, reader, 'buy'), { status: 503 });
  await db.prepare("UPDATE stripe_settings SET api_key=NULL WHERE mode='live'").run();
  await assert.rejects(checkout(db, reader, 'buy'), { status: 503 });
  assert.equal((await state()).state, 'creating');
});
