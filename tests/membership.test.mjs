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
