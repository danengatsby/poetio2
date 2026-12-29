import { DatabaseSync } from 'node:sqlite';
import { cleanRequests } from '../scripts/retention.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { migrate } from '../scripts/migrate.mjs';
import { openDatabase } from '../server/vps-storage.mjs';

const shop = await tsImport('../db/shop.ts', import.meta.url);
const rules = await tsImport('../lib/shop.ts', import.meta.url);
const BOOK = '7d3f5a1e-2b4c-4d6e-8f90-1a2b3c4d5e6f';
const OTHER = '11111111-2222-4333-8444-555555555555';

async function store(t) {
  const directory = mkdtempSync(join(tmpdir(), 'poetio-shop-'));
  const file = join(directory, 'poetio.sqlite3');
  await migrate(file, { create: true });
  const db = openDatabase(file);
  db.expire = now => {
    const sql = new DatabaseSync(file);
    try {
      cleanRequests(sql, now);
    } finally {
      sql.close();
    }
  };
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  await db.batch([
    db.prepare(
      "INSERT INTO book_files (id, object_key, file_name, content_type, byte_size, content_hash, owner_email, created_at) VALUES ('f', 'k', 'n', 'application/pdf', 1, 'h', 'o', 1)",
    ),
    db
      .prepare(
        "INSERT INTO books (id, title, author, description, file_id, price_1, price_2, revision, created_at, updated_at) VALUES (?, 'Europa', 'Autor', '', 'f', '49.90 RON', '59.90 RON', 1, 1, 1)",
      )
      .bind(BOOK),
    db
      .prepare(
        "INSERT INTO books (id, title, author, description, file_id, price_1, revision, created_at, updated_at) VALUES (?, 'Dolari', 'Autor', '', 'f', '10.00 USD', 1, 2, 2)",
      )
      .bind(OTHER),
  ]);
  await shop.saveShopSettings(db, {
    ...rules.DEFAULT_SHOP_SETTINGS,
    seller_name: 'Dan Enache',
    contact_email: 'autor@example.com',
    shipping_amount: '15',
  });
  await shop.saveBookShop(db, BOOK, { stock: 3, language: 'ro' });
  return db;
}

async function place(db, body) {
  return shop.createOrder(db, {
    ...body,
    attempt_key: crypto.randomUUID(),
    offer_token: (await shop.quote(db, body.items)).token,
  });
}

const customer = {
  name: 'Ana Pop',
  email: 'ana@example.com',
  phone: '+40 712 345 678',
  address: 'Str. Florilor 1',
  city: 'Iași',
  county: 'Iași',
  postal_code: '700000',
  payment_method: 'cod',
  accept_terms: true,
};

test('settings are validated, normalized and opened only when complete', async t => {
  const db = await store(t);
  const settings = await shop.getShopSettings(db);
  assert.equal(settings.shipping_amount, '15.00');
  for (const registration_url of [
    'http://buy.stripe.com/link',
    'https://buy.stripe.com.example.org/link',
    'https://buy.stripe.com/test_abc',
    'javascript:alert(1)',
    'https://user@buy.stripe.com/link',
    'https://buy.stripe.com/link?test=1',
  ])
    await assert.rejects(shop.saveShopSettings(db, { ...settings, registration_url }), /Stripe/);
  const link = 'https://buy.stripe.com/fixtureOnly';
  await shop.saveShopSettings(db, { ...settings, registration_url: link });
  assert.equal((await shop.getShopSettings(db)).registration_url, link);
  await shop.saveShopSettings(db, settings);
  assert.equal((await shop.getShopSettings(db)).registration_url, '');
  assert.equal(rules.shopReady(settings), true);
  assert.deepEqual(rules.paymentMethods(settings), ['cod']);
  await assert.rejects(shop.saveShopSettings(db, { ...settings, transfer_enabled: true, transfer_iban: '' }), /IBAN/);
  await assert.rejects(shop.saveShopSettings(db, { ...settings, shipping_amount: 'gratis' }), /Costul livrării/);
  await assert.rejects(
    shop.saveShopSettings(db, { ...settings, delivery_min_days: 5, delivery_max_days: 2 }),
    /Termenul maxim/,
  );
  assert.equal(rules.shopReady({ ...settings, seller_name: '' }), false);
});

test('a quote uses stored prices and stock, not what the browser sends', async t => {
  const db = await store(t);
  const offer = await shop.quote(db, [
    { book_id: BOOK, cover: 1, quantity: 2, unit_cents: 1 },
    { book_id: BOOK, cover: 2, quantity: 1 },
  ]);
  assert.deepEqual(
    offer.lines.map(line => [line.cover, line.unit_cents, line.problem]),
    [
      [1, 4990, ''],
      [2, 5990, ''],
    ],
  );
  assert.equal(offer.subtotal_cents, 2 * 4990 + 5990);
  assert.equal(offer.shipping_cents, 1500);
  assert.equal(offer.total_cents, 2 * 4990 + 5990 + 1500);
  assert.equal(offer.ok, true);
  // Both covers draw on the same three copies.
  assert.equal(
    (
      await shop.quote(db, [
        { book_id: BOOK, cover: 1, quantity: 2 },
        { book_id: BOOK, cover: 2, quantity: 2 },
      ])
    ).lines[1].problem,
    'too_many',
  );
  // A price in another currency than the shop's cannot be ordered.
  assert.equal((await shop.quote(db, [{ book_id: OTHER, cover: 1, quantity: 1 }])).lines[0].problem, 'unavailable');
  await assert.rejects(shop.quote(db, [{ book_id: BOOK, cover: 3, quantity: 1 }]), /nevalid/);
  await assert.rejects(shop.quote(db, []), /gol/);
  const line = { book_id: BOOK, cover: 1, quantity: 1 };
  await assert.rejects(shop.quote(db, Array(11).fill(line)), /prea mare/);
  await assert.rejects(shop.quote(db, [line, { ...line, quantity: 10 }]), /limita/);
  assert.equal((await shop.quote(db, [line, line])).lines[0].quantity, 2);
});

test('a disabled book cannot be ordered even with a price and stock, including in a mixed cart', async t => {
  const db = await store(t);
  const disabled = crypto.randomUUID();
  await db
    .prepare(
      "INSERT INTO books (id, title, author, description, file_id, price_1, price_2, revision, created_at, updated_at) VALUES (?, 'Pentru tine, femeie', 'Autor', '', 'f', '50.00 RON', '60.00 RON', 1, 3, 3)",
    )
    .bind(disabled)
    .run();
  const saved = await shop.saveBookShop(db, disabled, { stock: 3, language: 'ro', sale_disabled: true });
  assert.equal(saved.sale_disabled, true);
  const other = { book_id: BOOK, cover: 1, quantity: 1 };
  for (const cover of [1, 2]) {
    const items = [other, { book_id: disabled, cover, quantity: 1 }];
    const offer = await shop.quote(db, items);
    assert.equal(offer.ok, false);
    assert.deepEqual(
      offer.lines.map(line => line.problem),
      ['', 'unavailable'],
    );
    await assert.rejects(place(db, { ...customer, items }), { status: 409 });
  }
  assert.equal((await shop.getBookShop(db, disabled)).stock, 3);
  assert.equal((await shop.quote(db, [other])).ok, true);
});

test('a sale pause protects existing checkouts and survives separate stock and price changes', async t => {
  const db = await store(t);
  const items = [{ book_id: BOOK, cover: 1, quantity: 1 }];
  const body = { ...customer, items };
  const sent = await request(db, body);
  const code = (await stored(db, sent.request.id)).confirm_key;
  assert.equal((await shop.listShopBooks(db)).find(b => b.id === BOOK).sale_disabled, false);
  for (const sale_disabled of [null, 'false', 0, 1]) {
    await assert.rejects(shop.saveBookShop(db, BOOK, { sale_disabled }), { status: 400 });
  }
  const paused = await shop.saveBookShop(db, BOOK, { sale_disabled: true, expected_sale_disabled: false });
  assert.equal(paused.stock, 3);
  assert.equal(paused.price_1, '49.90 RON');
  await assert.rejects(shop.confirmOrderRequest(db, sent.request.id, code), { status: 409 });
  await assert.rejects(request(db, body), { status: 409 });
  await assert.rejects(shop.saveBookShop(db, BOOK, { sale_disabled: false, expected_sale_disabled: false }), {
    status: 409,
  });
  const edited = await shop.saveBookShop(db, BOOK, { revision: paused.revision, stock: 4, price_1: '42' });
  assert.equal(edited.sale_disabled, true);
  assert.equal((await shop.quote(db, items)).ok, false);
  const resumed = await shop.saveBookShop(db, BOOK, { sale_disabled: false, expected_sale_disabled: true });
  assert.equal(resumed.stock, 4);
  assert.equal(resumed.price_1, '42.00 RON');
  assert.equal((await shop.quote(db, items)).ok, true);
});

test('an order takes a number, totals from the database and decrements the stock', async t => {
  const db = await store(t);
  const first = await place(db, { ...customer, items: [{ book_id: BOOK, cover: 1, quantity: 2 }] });
  assert.equal(first.number, 1001);
  assert.match(first.key, /^[0-9a-f]{48}$/);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 1);
  const order = await shop.getCustomerOrder(db, first.id, first.key);
  assert.equal(order.total_cents, 2 * 4990 + 1500);
  assert.equal(order.items[0].title, 'Europa');
  assert.equal(order.access_key, undefined);
  assert.equal(await shop.getCustomerOrder(db, first.id, 'a'.repeat(48)), null);

  // Two copies are no longer available: refused, nothing written.
  await assert.rejects(place(db, { ...customer, items: [{ book_id: BOOK, cover: 2, quantity: 2 }] }), {
    status: 409,
  });
  assert.equal((await shop.listOrders(db, 'all', 0)).orders.length, 1);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 1);
  const second = await place(db, { ...customer, items: [{ book_id: BOOK, cover: 2, quantity: 1 }] });
  assert.equal(second.number, 1002);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 0);
  assert.equal((await shop.quote(db, [{ book_id: BOOK, cover: 1, quantity: 1 }])).lines[0].problem, 'sold_out');
});

test('orders refuse incomplete details, bots and unavailable payment methods', async t => {
  const db = await store(t);
  const items = [{ book_id: BOOK, cover: 1, quantity: 1 }];
  await assert.rejects(place(db, { ...customer, items, phone: 'abc' }), /telefon/);
  await assert.rejects(place(db, { ...customer, items, email: 'nu' }), /email/);
  await assert.rejects(place(db, { ...customer, items, accept_terms: false }), /termenii/);
  await assert.rejects(place(db, { ...customer, items, payment_method: 'transfer' }), /metodă de plată/);
  await assert.rejects(place(db, { ...customer, items, website: 'http://spam' }), /nu a putut/);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 3);
});

test('orders are limited per email or phone and for the whole shop', async t => {
  const db = await store(t);
  await shop.saveBookShop(db, BOOK, { stock: null, language: 'ro' });
  const items = [{ book_id: BOOK, cover: 1, quantity: 1 }];
  const { perContactPerDay, perHour, perDay } = rules.ORDER_LIMITS;
  for (let i = 0; i < perContactPerDay; i++) await place(db, { ...customer, items });
  // The same email in other letters, or the same phone written differently, is the same contact.
  await assert.rejects(place(db, { ...customer, items, email: 'ANA@example.com', phone: '0799 000 000' }), {
    status: 429,
    message: /ultimele 24 de ore.*autor@example\.com/,
  });
  await assert.rejects(place(db, { ...customer, items, email: 'alt@example.com', phone: '0040712345678' }), {
    status: 429,
  });
  // A refused order writes nothing.
  assert.equal((await shop.listOrders(db, 'all', 0)).orders.length, perContactPerDay);
  // Orders older than 24 hours no longer count.
  await db
    .prepare('UPDATE orders SET created_at = created_at - ?')
    .bind(25 * 3_600_000)
    .run();
  await place(db, { ...customer, items });

  // The shop as a whole: so many orders an hour, and so many in 24 hours.
  const fill = async (count, age) => {
    for (let i = 0; i < count; i++)
      await db
        .prepare(
          `INSERT INTO orders (id, number, access_key, customer_name, email, phone, address, city, county, postal_code,
             payment_method, currency, subtotal_cents, shipping_cents, total_cents, created_at, updated_at)
           SELECT ?, MAX(number) + 1, 'k', 'X', ?, ?, 'a', 'c', 'j', '', 'cod', 'RON', 1, 0, 1, ?, ?  FROM orders`,
        )
        .bind(
          crypto.randomUUID(),
          `x${i}-${age}@example.com`,
          `07${String(age).padStart(3, '0')}${String(i).padStart(5, '0')}`,
          Date.now() - age,
          Date.now() - age,
        )
        .run();
  };
  const other = { ...customer, email: 'nou@example.com', phone: '0733 111 222', items };
  await fill(perHour - 1, 60_000);
  await assert.rejects(place(db, other), { status: 429, message: /prea multe comenzi/ });
  await db
    .prepare('UPDATE orders SET created_at = created_at - ? WHERE created_at > ?')
    .bind(2 * 3_600_000, Date.now() - 3_600_000)
    .run();
  await place(db, other);
  await fill(perDay - perHour - 1, 3 * 3_600_000);
  await assert.rejects(place(db, { ...other, email: 'al-treilea@example.com', phone: '0744 333 444' }), {
    status: 429,
    message: /prea multe comenzi/,
  });
});

test('the per-address limit counts only recent events and forgets old keys', async () => {
  const limit = (await tsImport('../lib/rate-limit.ts', import.meta.url)).createRateLimit(2, 1000, 3);
  limit.record('1.1.1.1', 0);
  limit.record('1.1.1.1', 500);
  assert.equal(limit.allows('1.1.1.1', 900), false);
  assert.equal(limit.allows('1.1.1.1', 1200), true);
  assert.equal(limit.allows('2.2.2.2', 900), true);
  // Without an address (a request that did not come through nginx) nothing is limited.
  limit.record('', 900);
  assert.equal(limit.allows('', 900), true);
  for (const key of ['a', 'b', 'c']) limit.record(key, 1000);
  assert.equal(limit.allows('1.1.1.1', 1100), true);
});

test('status changes follow the order flow and a cancellation returns the copies once', async t => {
  const db = await store(t);
  const order = await place(db, { ...customer, items: [{ book_id: BOOK, cover: 1, quantity: 2 }] });
  await assert.rejects(shop.updateOrderStatus(db, order.id, { from: 'new', status: 'delivered' }), /nu este permisă/);
  assert.equal((await shop.updateOrderStatus(db, order.id, { from: 'new', status: 'confirmed' })).status, 'confirmed');
  assert.equal(
    (await shop.updateOrderStatus(db, order.id, { from: 'confirmed', status: 'cancelled' })).status,
    'cancelled',
  );
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 3);
  // A repeated cancellation from a stale page changes nothing.
  await assert.rejects(shop.updateOrderStatus(db, order.id, { from: 'confirmed', status: 'cancelled' }), {
    status: 409,
  });
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 3);
  const page = await shop.listOrders(db, 'cancelled', 0);
  assert.equal(page.counts.cancelled, 1);
  assert.equal(page.orders[0].number, 1001);
});

test('delivery estimates count working days', () => {
  // Friday 20 November 2026, 10:00 in Bucharest: Monday is the first working day after it.
  const friday = new Date('2026-11-20T08:00:00Z');
  assert.equal(
    rules.deliveryWindow(friday, { delivery_min_days: 2, delivery_max_days: 4 }, 'ro'),
    'marți, 24 noiembrie – joi, 26 noiembrie',
  );
  assert.equal(rules.formatMoney(4990, 'RON', 'ro'), '49,90 RON');
});

test('prices set on the shop page use its currency, need the current revision and keep the history', async t => {
  const db = await store(t);
  // OTHER is priced in USD; the shop sells in RON.
  assert.equal((await shop.quote(db, [{ book_id: OTHER, cover: 1, quantity: 1 }])).lines[0].problem, 'unavailable');
  const saved = await shop.saveBookShop(db, OTHER, { revision: 1, stock: null, language: '', price_1: '45,5' });
  assert.equal(saved.price_1, '45.50 RON');
  assert.equal(saved.price_2, null);
  assert.equal(saved.revision, 2);
  assert.equal((await shop.quote(db, [{ book_id: OTHER, cover: 1, quantity: 1 }])).lines[0].unit_cents, 4550);

  // A page loaded before another edit cannot overwrite it, and then changes nothing at all.
  await assert.rejects(shop.saveBookShop(db, OTHER, { revision: 1, stock: 5, language: '', price_1: '50' }), {
    status: 409,
  });
  assert.equal((await shop.getBookShop(db, OTHER)).stock, null);
  for (const amount of ['0', 'gratis', '1.234,50'])
    await assert.rejects(
      shop.saveBookShop(db, OTHER, { revision: 2, stock: null, language: '', price_2: amount }),
      /coperta 2/,
      amount,
    );

  const cleared = await shop.saveBookShop(db, OTHER, { revision: 2, stock: null, language: '', price_1: '' });
  assert.equal(cleared.price_1, null);
  // Stock and language alone leave the book's revision as it is.
  assert.equal((await shop.saveBookShop(db, OTHER, { stock: 2, language: 'ro' })).revision, 3);
  const history = (
    await db
      .prepare("SELECT revision, snapshot FROM content_history WHERE kind = 'book' AND entity_id = ? ORDER BY revision")
      .bind(OTHER)
      .all()
  ).results.map(row => [row.revision, JSON.parse(row.snapshot).price_1]);
  assert.deepEqual(history.slice(-2), [
    [2, '45.50 RON'],
    [3, null],
  ]);
});

test('a sale preserves its stock decrement when the owner edits a price from an open page', async t => {
  const db = await store(t);
  await place(db, { ...customer, items: [{ book_id: BOOK, cover: 1, quantity: 1 }] });
  const edit = { revision: 1, price_1: '48', currency: 'RON' };
  await assert.rejects(shop.saveBookShop(db, BOOK, { ...edit, stock: 5, expected_stock: 3 }), { status: 409 });
  await assert.rejects(shop.saveBookShop(db, BOOK, { ...edit, currency: 'USD' }), { status: 409 });
  const saved = await shop.saveBookShop(db, BOOK, edit);
  assert.equal(saved.price_1, '48.00 RON');
  assert.equal(saved.stock, 2);
  assert.equal(saved.language, 'ro');
});

test('a failed price update rolls back the inventory edit', async t => {
  const db = await store(t);
  await db
    .prepare(
      "CREATE TRIGGER reject_price BEFORE UPDATE OF price_1 ON books BEGIN SELECT RAISE(ABORT, 'price failed'); END",
    )
    .run();
  await assert.rejects(shop.saveBookShop(db, BOOK, { revision: 1, price_1: '48', stock: 5 }), /price failed/);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 3);
});

test('the seller address is saved and missing legal details are listed without closing the shop', async t => {
  const db = await store(t);
  let settings = await shop.getShopSettings(db);
  assert.equal(settings.seller_address, '');
  assert.equal(rules.shopReady(settings), true);
  assert.deepEqual(rules.legalGaps(settings), ['adresa vânzătorului', 'telefonul de contact']);
  await shop.saveShopSettings(db, {
    ...settings,
    seller_address: ' Str. Lungă 2\r\nIași ',
    contact_phone: '0700 000 000',
  });
  settings = await shop.getShopSettings(db);
  assert.equal(settings.seller_address, 'Str. Lungă 2\nIași');
  assert.equal(rules.addressLine(settings.seller_address), 'Str. Lungă 2, Iași');
  assert.deepEqual(rules.legalGaps(settings), []);
  await assert.rejects(shop.saveShopSettings(db, { ...settings, seller_address: 'x'.repeat(301) }), /maximum 300/);
});

test('retries return one receipt and only the accepted offer reserves stock', async t => {
  const db = await store(t),
    items = [{ book_id: BOOK, cover: 1, quantity: 1 }];
  const original = await shop.quote(db, items);
  const body = { ...customer, items, attempt_key: crypto.randomUUID(), offer_token: original.token, language: 'it' };
  await db.prepare("UPDATE books SET price_1='59.90 RON' WHERE id=?").bind(BOOK).run();
  await assert.rejects(shop.createOrder(db, body), { status: 409 });
  const changed = await shop.quote(db, items);
  const settings = await shop.getShopSettings(db);
  await shop.saveShopSettings(db, { ...settings, shipping_amount: '25' });
  await assert.rejects(shop.createOrder(db, { ...body, offer_token: changed.token }), { status: 409 });
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 3);
  assert.equal((await shop.listOrders(db, 'all', 0)).orders.length, 0);
  const accepted = { ...body, offer_token: (await shop.quote(db, items)).token };
  const [a, b] = await Promise.all([shop.createOrder(db, accepted), shop.createOrder(db, accepted)]);
  assert.equal(a.key, b.key);
  assert.equal(a.number, b.number);
  assert.notEqual(a.replayed, b.replayed);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 2);
  await shop.saveShopSettings(db, { ...settings, delivery_min_days: 8, delivery_max_days: 9 });
  const receipt = await shop.getCustomerOrder(db, a.id, a.key);
  assert.equal(receipt.delivery_min_days, settings.delivery_min_days);
  assert.equal(receipt.language, 'it');
  assert.equal(receipt.total_cents, 8490);
  await assert.rejects(shop.createOrder(db, { ...accepted, name: 'Alt nume' }), { status: 409 });
  assert.equal((await shop.createOrder(db, accepted, () => assert.fail('Retry counted as a new order'))).id, a.id);
  assert.equal(
    rules.deliveryWindow(new Date('2026-11-12T22:30:00Z'), { delivery_min_days: 1, delivery_max_days: 1 }, 'ro'),
    'luni, 16 noiembrie',
  );
});

async function request(db, body) {
  return shop.requestOrder(db, {
    ...body,
    attempt_key: body.attempt_key ?? crypto.randomUUID(),
    offer_token: (await shop.quote(db, body.items)).token,
  });
}

const stored = (db, id) =>
  db
    .prepare('SELECT confirm_key, request_hash, attempt_key, payload FROM order_requests WHERE id = ?')
    .bind(id)
    .first();

test('a checkout holds no stock and becomes an order only when confirmed from the email', async t => {
  const db = await store(t);
  const items = [{ book_id: BOOK, cover: 1, quantity: 2 }];
  const body = { ...customer, items, note: 'Sun la interfon', language: 'fr', attempt_key: crypto.randomUUID() };
  const sent = await request(db, body);
  assert.equal(sent.request.replayed, false);
  assert.equal(sent.order, undefined);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 3);
  assert.equal((await shop.listOrders(db, 'all', 0)).orders.length, 0);
  // Sending the same checkout again (a lost response) keeps one request.
  assert.deepEqual(await request(db, body), { request: { id: sent.request.id, replayed: true } });
  await assert.rejects(request(db, { ...body, name: 'Alt nume' }), { status: 409 });

  const row = await stored(db, sent.request.id);
  assert.match(row.confirm_key, /^[0-9a-f]{48}$/);
  assert.deepEqual(await shop.checkoutReceipt(db, row.attempt_key, row.request_hash), {
    request: { id: sent.request.id },
  });
  assert.equal(await shop.getOrderRequest(db, sent.request.id, 'a'.repeat(48)), null);
  await assert.rejects(shop.confirmOrderRequest(db, sent.request.id, 'a'.repeat(48)), { status: 404 });
  const view = await shop.getOrderRequest(db, sent.request.id, row.confirm_key);
  assert.equal(view.expired, false);
  assert.equal(view.order, null);
  assert.equal(view.language, 'fr');
  assert.equal(view.summary.total_cents, 2 * 4990 + 1500);
  assert.equal(view.summary.lines[0].title, 'Europa');
  assert.equal(view.customer.name, 'Ana Pop');
  assert.equal(view.customer.note, 'Sun la interfon');

  const order = await shop.confirmOrderRequest(db, sent.request.id, row.confirm_key);
  assert.equal(order.number, 1001);
  assert.equal(order.replayed, false);
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 1);
  const placed = await shop.getCustomerOrder(db, order.id, order.key);
  assert.equal(placed.language, 'fr');
  assert.equal(placed.note, 'Sun la interfon');
  assert.equal((await db.prepare('SELECT SUM(confirmed) AS n FROM checkout_counts').first()).n, 1);
  // The request keeps no personal details once confirmed.
  assert.equal((await stored(db, sent.request.id)).payload, '{}');
  // Confirming twice, or sending the checkout again, leads to the same order.
  assert.deepEqual(await shop.confirmOrderRequest(db, sent.request.id, row.confirm_key), { ...order, replayed: true });
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 1);
  assert.equal((await request(db, body)).order.id, order.id);
  assert.equal((await shop.checkoutReceipt(db, row.attempt_key, row.request_hash)).order.id, order.id);
  assert.deepEqual((await shop.getOrderRequest(db, sent.request.id, row.confirm_key)).order, {
    id: order.id,
    key: order.key,
  });
});

test('confirmation checks stock and prices again and stops after the link expires', async t => {
  const db = await store(t);
  const items = [{ book_id: BOOK, cover: 1, quantity: 2 }];
  const first = (await request(db, { ...customer, items })).request;
  const second = (await request(db, { ...customer, items, email: 'ion@example.com', phone: '0733 000 111' })).request;
  // Unconfirmed requests do not hold the copies: whoever confirms first gets them.
  await shop.confirmOrderRequest(db, second.id, (await stored(db, second.id)).confirm_key);
  await assert.rejects(shop.confirmOrderRequest(db, first.id, (await stored(db, first.id)).confirm_key), {
    status: 409,
  });
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 1);

  const late = (await request(db, { ...customer, items: [{ book_id: BOOK, cover: 1, quantity: 1 }] })).request;
  await db
    .prepare('UPDATE order_requests SET created_at = created_at - ? WHERE id = ?')
    .bind((rules.CONFIRM_HOURS + 1) * 3_600_000, late.id)
    .run();
  const code = (await stored(db, late.id)).confirm_key;
  assert.equal((await shop.getOrderRequest(db, late.id, code)).expired, true);
  await assert.rejects(shop.confirmOrderRequest(db, late.id, code), { status: 410 });
  assert.equal((await shop.getBookShop(db, BOOK)).stock, 1);
  assert.equal((await shop.listOrders(db, 'all', 0)).orders.length, 1);
});

test('requests are limited per contact and for the whole shop, and deleted after two days', async t => {
  const db = await store(t);
  await shop.saveBookShop(db, BOOK, { stock: null, language: 'ro' });
  const items = [{ book_id: BOOK, cover: 1, quantity: 1 }];
  const { perContactPerDay, perHour } = rules.REQUEST_LIMITS;
  for (let i = 0; i < perContactPerDay; i++) await request(db, { ...customer, items });
  await assert.rejects(request(db, { ...customer, items, email: 'ANA@example.com', phone: '0799 000 000' }), {
    status: 429,
    message: /ultimele 24 de ore/,
  });
  const count = async () => (await db.prepare('SELECT COUNT(*) AS n FROM order_requests').first()).n;
  assert.equal(await count(), perContactPerDay);
  // None of them holds a copy or counts as an order.
  assert.equal((await shop.listOrders(db, 'all', 0)).orders.length, 0);

  for (let i = perContactPerDay; i < perHour; i++)
    await db
      .prepare(
        `INSERT INTO order_requests (id, attempt_key, request_hash, confirm_key, email, phone, payload, summary, created_at)
         VALUES (?, ?, 'h', 'k', ?, ?, '{}', '{}', ?)`,
      )
      .bind(
        crypto.randomUUID(),
        crypto.randomUUID(),
        `x${i}@example.com`,
        `07${String(i).padStart(8, '0')}`,
        Date.now(),
      )
      .run();
  const other = { ...customer, email: 'nou@example.com', phone: '0733 111 222', items };
  await assert.rejects(request(db, other), { status: 429, message: /prea multe comenzi/ });

  // Two days later the requests, with the details typed in, are gone and no longer count.
  await db
    .prepare('UPDATE order_requests SET created_at = created_at - ?')
    .bind((rules.REQUEST_KEEP_HOURS + 1) * 3_600_000)
    .run();
  await request(db, other);
  assert.equal(await count(), 1);
});

test('only one reminder, cancellation invalidates the link and idle cleanup needs no new orders', async t => {
  const db = await store(t);
  const { request: sent } = await request(db, { ...customer, items: [{ book_id: BOOK, cover: 1, quantity: 1 }] });
  const { attempt_key: key, request_hash: hash, confirm_key: code } = await stored(db, sent.id);
  const now = Date.now();
  await assert.rejects(shop.resendConfirmation(db, key, hash, now), { status: 429 });
  assert.deepEqual(await shop.resendConfirmation(db, key, hash, now + 121000), { queued: true });
  await assert.rejects(shop.resendConfirmation(db, key, hash, now + 122000), { status: 429 });
  await shop.changeCheckout(db, key, hash);
  assert.equal(await shop.getOrderRequest(db, sent.id, code), null);
  await assert.rejects(shop.confirmOrderRequest(db, sent.id, code), { status: 404 });
  const other = await request(db, { ...customer, items: [{ book_id: BOOK, cover: 1, quantity: 1 }] });
  db.expire(now + 25 * 3600000);
  assert.equal(
    (await db.prepare("SELECT count(*) n FROM order_requests WHERE payload='{}' AND email='' AND phone=''").first()).n,
    2,
  );
  db.expire(now + 49 * 3600000);
  assert.equal(await stored(db, other.request.id), null);
  assert.equal((await db.prepare('select count(*) n from checkout_counts').first()).n, 2);
});

test('one line-item query covers 20 orders and preserves amounts', async t => {
  const db = await store(t);
  for (let i = 1; i <= 20; i++) {
    await db
      .prepare(
        `INSERT INTO orders (id,number,access_key,customer_name,email,phone,address,city,county,postal_code,payment_method,currency,subtotal_cents,shipping_cents,total_cents,created_at,updated_at)
   VALUES(?,?,'private','X','mail','phone','street','city','county','','cod','RON',?,0,?,?,?)`,
      )
      .bind('o' + i, i, 4990 * i, 4990 * i, i, i)
      .run();
    await db
      .prepare(
        "INSERT INTO order_items (order_id,book_id,cover,title,unit_cents,quantity) VALUES(?,?,1,'Europa',4990,?)",
      )
      .bind('o' + i, BOOK, i)
      .run();
  }
  let reads = 0;
  const tracked = {
    prepare(sql) {
      if (/FROM order_items/i.test(sql)) reads++;
      return db.prepare(sql);
    },
  };
  const { orders } = await shop.listOrders(tracked, 'all', 0);
  assert.equal(orders.length, 20);
  assert.equal(reads, 1);
  for (const order of orders) {
    assert.equal(order.access_key, undefined);
    assert.equal(order.items.length, 1);
    assert.equal(order.total_cents, order.items[0].quantity * order.items[0].unit_cents);
  }
});
