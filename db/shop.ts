import { DELETE_OLD_REQUESTS } from '../lib/retention';
// Books sold directly on Poetio: settings, quotes from current prices and stock, orders.
import { createHash } from 'node:crypto';
import { siteLanguage } from '../lib/site-language';
import { AppError } from '../lib/access';
import { normalizeBookPrice } from '../lib/book-price';
import { validImageId } from './images';
import type { Database } from './poems';
import type { SiteLanguage } from '../lib/poem-types';
import {
  BOOK_LANGUAGES,
  CHECKOUT_KEYS,
  CONFIRM_HOURS,
  DEFAULT_SHOP_SETTINGS,
  MAX_CART_LINES,
  MAX_ITEM_QUANTITY,
  NEXT_STATUSES,
  ORDER_LIMITS,
  ORDER_STATUSES,
  REQUEST_KEEP_HOURS,
  REQUEST_LIMITS,
  amountCents,
  checkoutIdentity,
  isCurrency,
  paymentMethods,
  priceCents,
  shopReady,
  type OrderStatus,
  type PaymentMethod,
  type ShopSettings,
} from '../lib/shop';

type Row = Record<string, unknown>;

export async function getShopSettings(db: Database): Promise<ShopSettings> {
  const rows = (await db.prepare('SELECT key, value FROM shop_settings').all<{ key: string; value: string }>()).results;
  const saved = Object.fromEntries(rows.map(row => [row.key, row.value]));
  const settings = { ...DEFAULT_SHOP_SETTINGS };
  for (const key of Object.keys(settings) as (keyof ShopSettings)[]) {
    if (saved[key] === undefined) continue;
    const value = saved[key];
    if (typeof settings[key] === 'number') (settings as Row)[key] = Number(value);
    else if (typeof settings[key] === 'boolean') (settings as Row)[key] = value === '1';
    else (settings as Row)[key] = value;
  }
  return settings;
}

export async function saveShopSettings(db: Database, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Setările lipsesc.');
  const data = value as Row;
  const text = (key: keyof ShopSettings, max: number, label: string) => {
    const item = data[key] ?? '';
    if (typeof item !== 'string' || item.trim().length > max)
      throw new AppError(400, `${label}: maximum ${max} de caractere.`);
    return item.replace(/\r\n?/g, '\n').trim();
  };
  const days = (key: 'delivery_min_days' | 'delivery_max_days') => {
    const item = Number(data[key]);
    if (!Number.isInteger(item) || item < 0 || item > 60)
      throw new AppError(400, 'Termenul de livrare: între 0 și 60 de zile lucrătoare.');
    return item;
  };
  const shipping = text('shipping_amount', 12, 'Costul livrării').replace(',', '.');
  const normalizedShipping =
    shipping === '' ? '' : /^\d{1,6}(\.\d{1,2})?$/.test(shipping) ? Number(shipping).toFixed(2) : null;
  if (normalizedShipping === null)
    throw new AppError(400, 'Costul livrării trebuie să fie o sumă, de exemplu 15,00 (sau 0 pentru livrare gratuită).');
  const email = text('contact_email', 200, 'Email');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new AppError(400, 'Adresa de email de contact nu este validă.');
  const iban = text('transfer_iban', 42, 'IBAN').replace(/\s+/g, '').toUpperCase();
  if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) throw new AppError(400, 'IBAN-ul nu pare valid.');
  const registrationUrl = text('registration_url', 2048, 'Link de plată');
  if (registrationUrl && !/^https:\/\/buy\.stripe\.com\/(?!test_)[a-zA-Z0-9_-]+$/.test(registrationUrl))
    throw new AppError(400, 'Folosește linkul public de plată Stripe în modul live, fără parametri.');
  if (!isCurrency(data.currency)) throw new AppError(400, 'Alege moneda magazinului.');
  const settings: ShopSettings = {
    seller_name: text('seller_name', 160, 'Vânzător'),
    seller_address: text('seller_address', 300, 'Adresa vânzătorului'),
    seller_details: text('seller_details', 1000, 'Datele vânzătorului'),
    contact_email: email,
    contact_phone: text('contact_phone', 40, 'Telefon'),
    currency: data.currency,
    shipping_amount: normalizedShipping,
    delivery_min_days: days('delivery_min_days'),
    delivery_max_days: days('delivery_max_days'),
    cod_enabled: data.cod_enabled === true,
    transfer_enabled: data.transfer_enabled === true,
    transfer_iban: iban,
    transfer_bank: text('transfer_bank', 120, 'Banca'),
    transfer_beneficiary: text('transfer_beneficiary', 160, 'Beneficiar'),
    registration_url: registrationUrl,
  };
  if (settings.delivery_max_days < settings.delivery_min_days)
    throw new AppError(400, 'Termenul maxim de livrare nu poate fi mai mic decât cel minim.');
  if (settings.transfer_enabled && !settings.transfer_iban)
    throw new AppError(400, 'Pentru plata prin transfer bancar completează IBAN-ul.');
  // One prepared statement per key: the VPS SQLite adapter keeps a single binding per statement.
  await db.batch(
    Object.entries(settings).map(([key, item]) =>
      db
        .prepare(
          'INSERT INTO shop_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        )
        .bind(key, typeof item === 'boolean' ? (item ? '1' : '0') : String(item)),
    ),
  );
  return settings;
}

export type ShopBook = {
  id: string;
  title: string;
  author: string;
  image_id: string | null;
  image_2_id: string | null;
  price_1: string | null;
  price_2: string | null;
  /** The book's revision, so a price saved here cannot overwrite a newer edit. */
  revision: number;
  stock: number | null;
  language: string;
  sale_disabled: boolean;
};

type ShopBookRow = Omit<ShopBook, 'sale_disabled'> & { sale_disabled: number };
const shopBook = (row: ShopBookRow): ShopBook => ({ ...row, sale_disabled: Boolean(row.sale_disabled) });

const shopBookQuery = `SELECT books.id, books.title, books.author, books.image_id, books.image_2_id,
  books.price_1, books.price_2, books.revision, book_shop.stock, COALESCE(book_shop.language, '') AS language,
  COALESCE(book_shop.sale_disabled, 0) AS sale_disabled
  FROM books LEFT JOIN book_shop ON book_shop.book_id = books.id`;

export async function listShopBooks(db: Database): Promise<ShopBook[]> {
  return (
    await db.prepare(`${shopBookQuery} ORDER BY books.created_at DESC, books.id DESC`).all<ShopBookRow>()
  ).results.map(shopBook);
}

async function getShopBook(db: Database, bookId: string) {
  const book = await db.prepare(`${shopBookQuery} WHERE books.id = ?`).bind(bookId).first<ShopBookRow>();
  if (!book) throw new AppError(404, 'Cartea nu mai există.');
  return shopBook(book);
}

function coverPrice(amount: unknown, currency: string, cover: number) {
  if (amount === null || (typeof amount === 'string' && !amount.trim())) return null;
  const price = typeof amount === 'string' && normalizeBookPrice(`${amount.trim()} ${currency}`);
  if (!price) throw new AppError(400, `Scrie pentru coperta ${cover} un preț mai mare decât zero, de exemplu 45,50.`);
  return price;
}

export async function getBookShop(db: Database, bookId: string) {
  return (
    (await db
      .prepare('SELECT stock, language FROM book_shop WHERE book_id = ?')
      .bind(bookId)
      .first<{ stock: number | null; language: string }>()) ?? { stock: null, language: '' }
  );
}

export async function saveBookShop(db: Database, bookId: unknown, value: unknown): Promise<ShopBook> {
  if (!validImageId(bookId)) throw new AppError(400, 'Cartea este nevalidă.');
  const data = (value && typeof value === 'object' ? value : {}) as Row;
  const book = await getShopBook(db, bookId);
  const stock =
    data.stock === undefined ? book.stock : data.stock === null || data.stock === '' ? null : Number(data.stock);
  if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 100000))
    throw new AppError(400, 'Stocul trebuie să fie un număr întreg între 0 și 100000, sau gol (nelimitat).');
  const disabled = data.sale_disabled === undefined ? book.sale_disabled : data.sale_disabled;
  if (typeof disabled !== 'boolean') throw new AppError(400, 'Opțiunea de vânzare este nevalidă.');
  const language = data.language === undefined ? book.language : data.language;
  if (typeof language !== 'string' || (language && !Object.hasOwn(BOOK_LANGUAGES, language)))
    throw new AppError(400, 'Limba cărții nu este în listă.');

  const conflict = () =>
    new AppError(409, 'Datele cărții sau moneda magazinului s-au schimbat. Reîncarcă pagina înainte de a salva.');
  if (
    (data.expected_sale_disabled !== undefined && data.expected_sale_disabled !== book.sale_disabled) ||
    (data.expected_stock !== undefined && data.expected_stock !== book.stock) ||
    (data.expected_language !== undefined && data.expected_language !== book.language)
  )
    throw conflict();

  const edits = (['price_1', 'price_2'] as const).filter(key => data[key] !== undefined);
  const currency = edits.length ? (await getShopSettings(db)).currency : null;
  if (currency !== null) {
    if (!Number.isInteger(data.revision)) throw new AppError(400, 'Reîncarcă pagina înainte de a salva prețul.');
    if (book.revision !== data.revision) throw conflict();
    if (data.currency !== undefined && data.currency !== currency) throw conflict();
  }

  // Compare the snapshot inside the transaction as a sale or another edit may have just changed it.
  const inventory = db
    .prepare(
      `INSERT INTO book_shop (book_id, stock, language, sale_disabled)
     SELECT books.id, ?, ?, ? FROM books LEFT JOIN book_shop ON book_shop.book_id = books.id
     WHERE books.id = ? AND books.revision = ? AND book_shop.stock IS ?
       AND COALESCE(book_shop.language, '') = ? AND COALESCE(book_shop.sale_disabled, 0) = ?
       AND (? IS NULL OR COALESCE((SELECT value FROM shop_settings WHERE key = 'currency'), ?) = ?)
     ON CONFLICT(book_id) DO UPDATE SET stock = excluded.stock, language = excluded.language, sale_disabled = excluded.sale_disabled`,
    )
    .bind(
      stock,
      language,
      Number(disabled),
      bookId,
      book.revision,
      book.stock,
      book.language,
      Number(book.sale_disabled),
      currency,
      DEFAULT_SHOP_SETTINGS.currency,
      currency,
    );
  const statements = [inventory];
  if (currency !== null) {
    const prices = edits.map(key => coverPrice(data[key], currency, key === 'price_1' ? 1 : 2));
    // changes() is the affected row count of the inventory statement in this same batch.
    statements.push(
      db
        .prepare(
          `UPDATE books SET ${edits.map(key => `${key} = ?`).join(', ')}, revision = revision + 1, updated_at = ?
       WHERE id = ? AND changes() = 1`,
        )
        .bind(...prices, Date.now(), bookId),
    );
  }
  const [saved] = (await db.batch(statements)) as { meta: { changes: number } }[];
  if (!saved.meta.changes) throw conflict();
  return getShopBook(db, bookId);
}

export type QuoteLine = {
  book_id: string;
  cover: 1 | 2;
  title: string;
  author: string;
  image_id: string | null;
  quantity: number;
  unit_cents: number;
  currency: string;
  stock: number | null;
  problem: '' | 'unavailable' | 'sold_out' | 'too_many';
};
export type Quote = {
  token: string;
  lines: QuoteLine[];
  currency: string;
  subtotal_cents: number;
  shipping_cents: number;
  total_cents: number;
  ok: boolean;
};

function readItems(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_CART_LINES)
    throw new AppError(400, 'Coșul este gol sau prea mare.');
  const items = new Map<string, { book_id: string; cover: 1 | 2; quantity: number }>();
  for (const item of value) {
    const data = (item && typeof item === 'object' ? item : {}) as Row;
    const cover = data.cover === 2 ? 2 : data.cover === 1 ? 1 : null;
    const quantity = Number(data.quantity);
    if (
      !validImageId(data.book_id) ||
      !cover ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > MAX_ITEM_QUANTITY
    )
      throw new AppError(400, 'Un produs din coș este nevalid.');
    const key = `${data.book_id}:${cover}`;
    const total = (items.get(key)?.quantity ?? 0) + quantity;
    if (total > MAX_ITEM_QUANTITY) throw new AppError(400, 'Cantitatea depășește limita pe variantă.');
    items.set(key, {
      book_id: data.book_id,
      cover,
      quantity: total,
    });
  }
  return [...items.values()];
}

/** Current prices, stock and delivery for a cart; never trusts prices sent by the browser. */
export async function quote(db: Database, value: unknown, settings?: ShopSettings): Promise<Quote> {
  const shop = settings ?? (await getShopSettings(db));
  const items = readItems(value);
  const lines: QuoteLine[] = [];
  const stockUsed = new Map<string, number>();
  for (const item of items) {
    const book = await db
      .prepare(
        `SELECT books.title, books.author, books.image_id, books.image_2_id, books.price_1, books.price_2, book_shop.stock AS stock, book_shop.sale_disabled
         FROM books LEFT JOIN book_shop ON book_shop.book_id = books.id WHERE books.id = ?`,
      )
      .bind(item.book_id)
      .first<Row>();
    const price = priceCents(book ? ((item.cover === 1 ? book.price_1 : book.price_2) as string | null) : null);
    const stock = (book?.stock as number | null | undefined) ?? null;
    const used = (stockUsed.get(item.book_id) ?? 0) + item.quantity;
    stockUsed.set(item.book_id, used);
    lines.push({
      ...item,
      title: (book?.title as string) ?? '',
      author: (book?.author as string) ?? '',
      image_id: ((item.cover === 2 ? book?.image_2_id : book?.image_id) as string | null) ?? null,
      unit_cents: price?.cents ?? 0,
      currency: price?.currency ?? shop.currency,
      stock,
      problem:
        !book || book.sale_disabled || !price || price.currency !== shop.currency
          ? 'unavailable'
          : stock === 0
            ? 'sold_out'
            : stock !== null && used > stock
              ? 'too_many'
              : '',
    });
  }
  const subtotal = lines.reduce((sum, line) => sum + line.unit_cents * line.quantity, 0);
  const shipping = amountCents(shop.shipping_amount) ?? 0;
  return {
    token: digest([
      shop.currency,
      shipping,
      shop.delivery_min_days,
      shop.delivery_max_days,
      lines.map(line => [line.book_id, line.cover, line.quantity, line.unit_cents, line.title]),
    ]),
    lines,
    currency: shop.currency,
    subtotal_cents: subtotal,
    shipping_cents: shipping,
    total_cents: subtotal + shipping,
    ok: shopReady(shop) && lines.every(line => !line.problem),
  };
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const HOUR = 3_600_000;
// Phone numbers typed as +40 712 345 678, 0712345678 or 0040712345678 are the same number.
const phoneKey = (phone: string) => phone.replace(/\D/g, '').slice(-9);

/**
 * Refuses an order or a request when its contact details or the whole shop have sent too many
 * recently. The table name comes only from the two literals in the signature.
 */
async function checkLimits(
  db: Database,
  table: 'orders' | 'order_requests',
  limits: { perContactPerDay: number; perHour: number; perDay: number },
  customer: { email: string; phone: string },
  settings: ShopSettings,
  now: number,
) {
  const recent = (
    await db
      .prepare(`SELECT email, phone, created_at FROM ${table} WHERE created_at > ?`)
      .bind(now - 24 * HOUR)
      .all<{ email: string; phone: string; created_at: number }>()
  ).results;
  const contact = settings.contact_email ? ` sau scrie-ne la ${settings.contact_email}` : '';
  const email = customer.email.toLowerCase(),
    phone = phoneKey(customer.phone);
  const sameContact = recent.filter(order => order.email.toLowerCase() === email || phoneKey(order.phone) === phone);
  if (sameContact.length >= limits.perContactPerDay)
    throw new AppError(
      429,
      `Cu acest email sau telefon s-au trimis deja ${sameContact.length} comenzi în ultimele 24 de ore. Pentru o comandă nouă, revino mâine${contact}.`,
    );
  if (recent.length >= limits.perDay || recent.filter(order => order.created_at > now - HOUR).length >= limits.perHour)
    throw new AppError(429, `Magazinul primește acum prea multe comenzi. Încearcă din nou peste o oră${contact}.`);
}

const randomKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(24)), byte => byte.toString(16).padStart(2, '0')).join('');

/** Whether a secret from a link matches the stored one, comparing the whole key in constant time. */
function sameKey(stored: string, key: string) {
  let difference = stored.length ^ key.length;
  for (let index = 0; index < key.length; index++) difference |= stored.charCodeAt(index) ^ key.charCodeAt(index);
  return difference === 0;
}

type Checkout = {
  data: Row;
  customer: {
    name: string;
    email: string;
    phone: string;
    address: string;
    city: string;
    county: string;
    postal_code: string;
    note: string;
  };
  method: PaymentMethod;
  language: SiteLanguage;
  attemptKey: string;
  requestHash: string;
};

/** The details typed at checkout, checked and tidied; refuses what the buyer has to correct. */
function readCheckout(value: unknown): Checkout {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Comanda este goală.');
  const data = value as Row;
  // A field people do not see; bots fill it in.
  if (data.website) throw new AppError(400, 'Comanda nu a putut fi trimisă.');

  const text = (key: string, label: string, max: number, required = true) => {
    const item = typeof data[key] === 'string' ? (data[key] as string).replace(/\s+/g, ' ').trim() : '';
    if (required && !item) throw new AppError(400, `Completează câmpul „${label}”.`);
    if (item.length > max) throw new AppError(400, `${label}: maximum ${max} de caractere.`);
    return item;
  };
  const customer = {
    name: text('name', 'Nume și prenume', 120),
    email: text('email', 'Email', 200),
    phone: text('phone', 'Telefon', 30),
    address: text('address', 'Adresa', 300),
    city: text('city', 'Localitatea', 100),
    county: text('county', 'Județul', 100),
    postal_code: text('postal_code', 'Cod poștal', 12, false),
    note: typeof data.note === 'string' ? data.note.trim().slice(0, 1000) : '',
  };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) throw new AppError(400, 'Adresa de email nu este validă.');
  if (!/^\+?[\d\s().-]{6,30}$/.test(customer.phone)) throw new AppError(400, 'Numărul de telefon nu este valid.');
  if (
    !validImageId(data.attempt_key) ||
    typeof data.offer_token !== 'string' ||
    !/^[a-f0-9]{64}$/.test(data.offer_token)
  )
    throw new AppError(409, 'Reîncarcă oferta înainte de a confirma comanda.');
  return {
    data,
    customer,
    method: data.payment_method as PaymentMethod,
    language: siteLanguage(typeof data.language === 'string' ? data.language : null),
    attemptKey: data.attempt_key,
    requestHash: digest(checkoutIdentity(data)),
  };
}

/** The shop's settings, once it takes orders with this payment method and the terms are accepted. */
async function openShop(db: Database, checkout: Checkout) {
  const settings = await getShopSettings(db);
  if (!shopReady(settings)) throw new AppError(409, 'Comenzile nu sunt deschise încă.');
  if (!paymentMethods(settings).includes(checkout.method))
    throw new AppError(409, 'Alege o metodă de plată disponibilă.');
  if (checkout.data.accept_terms !== true) throw new AppError(400, 'Pentru a comanda, acceptă termenii și condițiile.');
  return settings;
}

/** Today's quote for the cart, refused unless it is still the offer the buyer accepted. */
async function acceptedOffer(db: Database, checkout: Checkout, settings: ShopSettings) {
  const offer = await quote(db, checkout.data.items, settings);
  if (!offer.ok || offer.token !== checkout.data.offer_token)
    throw new AppError(409, 'Prețul sau stocul unui produs s-a schimbat. Verifică din nou coșul înainte de a comanda.');
  return offer;
}

export type OrderReceipt = { id: string; number: number; key: string; replayed: boolean };

/** The order already placed from this checkout attempt, if any; refuses the attempt key with other details. */
async function placedOrder(db: Database, checkout: Checkout): Promise<OrderReceipt | null> {
  const previous = await db
    .prepare('SELECT id,number,access_key,request_hash FROM orders WHERE attempt_key=?')
    .bind(checkout.attemptKey)
    .first<{ id: string; number: number; access_key: string; request_hash: string }>();
  if (!previous) return null;
  if (previous.request_hash !== checkout.requestHash)
    throw new AppError(409, 'Datele diferă de comanda deja confirmată.');
  return { id: previous.id, number: previous.number, key: previous.access_key, replayed: true };
}

export async function createOrder(db: Database, value: unknown, allowNew: () => void | Promise<void> = () => {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const stamp = db.changeStamp();
    try {
      const result = await placeOrder(db, value, allowNew, stamp);
      if (result) return result;
    } catch (error) {
      if (db.changeStamp() === stamp || !(error instanceof AppError)) throw error;
    }
  }
  throw new AppError(409, 'Magazinul s-a modificat între timp. Verifică oferta și reîncearcă.');
}

async function placeOrder(
  db: Database,
  value: unknown,
  allowNew: () => void | Promise<void>,
  stamp: string,
): Promise<OrderReceipt | null> {
  const checkout = readCheckout(value);
  const previous = await placedOrder(db, checkout);
  if (previous) return previous;
  await allowNew();
  const settings = await openShop(db, checkout);
  await checkLimits(db, 'orders', ORDER_LIMITS, checkout.customer, settings, Date.now());
  const offer = await acceptedOffer(db, checkout, settings);
  const { customer } = checkout;

  const id = crypto.randomUUID(),
    key = randomKey(),
    now = Date.now();
  const statements = [
    ...offer.lines
      .filter(line => line.stock !== null)
      .map(line =>
        db.prepare('UPDATE book_shop SET stock = stock - ? WHERE book_id = ?').bind(line.quantity, line.book_id),
      ),
    db
      .prepare(
        `INSERT INTO orders (id, number, access_key, status, customer_name, email, phone, address, city, county, postal_code, note,
           payment_method, currency, subtotal_cents, shipping_cents, total_cents, created_at, updated_at, attempt_key,request_hash,language,delivery_min_days,delivery_max_days)
         SELECT ?, COALESCE(MAX(number), 1000) + 1, ?, 'new', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM orders`,
      )
      .bind(
        id,
        key,
        customer.name,
        customer.email,
        customer.phone,
        customer.address,
        customer.city,
        customer.county,
        customer.postal_code,
        customer.note,
        checkout.method,
        offer.currency,
        offer.subtotal_cents,
        offer.shipping_cents,
        offer.total_cents,
        now,
        now,
        checkout.attemptKey,
        checkout.requestHash,
        checkout.language,
        settings.delivery_min_days,
        settings.delivery_max_days,
      ),
    ...offer.lines.map(line =>
      db
        .prepare(
          'INSERT INTO order_items (order_id, book_id, cover, title, unit_cents, quantity) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, line.book_id, line.cover, line.title, line.unit_cents, line.quantity),
    ),
  ];
  try {
    if ((await db.batch(statements, stamp)) === null) return null;
  } catch (error) {
    if (/book_shop_stock_not_negative|CHECK constraint/i.test(String((error as Error)?.message)))
      throw new AppError(409, 'Între timp s-a epuizat stocul unei cărți din coș. Verifică din nou coșul.');
    throw error;
  }
  const order = await db.prepare('SELECT number FROM orders WHERE id = ?').bind(id).first<{ number: number }>();
  return { id, key, number: order!.number, replayed: false };
}

/** What the confirmation email and page show: the server's quote, never text the buyer typed. */
export type RequestSummary = Pick<Quote, 'currency' | 'subtotal_cents' | 'shipping_cents' | 'total_cents'> & {
  lines: Pick<QuoteLine, 'book_id' | 'cover' | 'title' | 'author' | 'image_id' | 'quantity' | 'unit_cents'>[];
  payment_method: PaymentMethod;
  /** Sent from the cart rather than "Buy now": the cart is emptied once the order is confirmed. */
  from_cart: boolean;
};

export type CheckoutResult = { order: OrderReceipt } | { request: { id: string; replayed: boolean } };

/** The request already sent from this checkout attempt, if any; refuses the attempt key with other details. */
async function sentRequest(db: Database, checkout: Checkout) {
  const previous = await db
    .prepare('SELECT id, request_hash, created_at, confirm_key FROM order_requests WHERE attempt_key = ?')
    .bind(checkout.attemptKey)
    .first<{ id: string; request_hash: string; confirm_key: string; created_at: number }>();
  if (!previous) return null;
  if (previous.request_hash !== checkout.requestHash) throw new AppError(409, 'Datele diferă de comanda deja trimisă.');
  if (!previous.confirm_key || requestExpired(previous))
    throw new AppError(410, 'Cererea a expirat. Trimite o cerere nouă.');
  return previous.id;
}

/**
 * Records a checkout to be confirmed from the email sent to the address typed in
 * (scripts/notify-comments.py). It holds no stock and places no order: confirmOrderRequest does.
 * Sending the same attempt again returns the same request, or the order once it is confirmed.
 */
export async function requestOrder(
  db: Database,
  value: unknown,
  allowNew: () => void = () => {},
): Promise<CheckoutResult> {
  const checkout = readCheckout(value);
  const placed = await placedOrder(db, checkout);
  if (placed) return { order: placed };
  const sent = await sentRequest(db, checkout);
  if (sent) return { request: { id: sent, replayed: true } };
  allowNew();
  const settings = await openShop(db, checkout);
  const now = Date.now();
  await db
    .prepare(DELETE_OLD_REQUESTS)
    .bind(now - REQUEST_KEEP_HOURS * HOUR)
    .run();
  await checkLimits(db, 'order_requests', REQUEST_LIMITS, checkout.customer, settings, now);
  const offer = await acceptedOffer(db, checkout, settings);
  const summary: RequestSummary = {
    lines: offer.lines.map(({ book_id, cover, title, author, image_id, quantity, unit_cents }) => ({
      book_id,
      cover,
      title,
      author,
      image_id,
      quantity,
      unit_cents,
    })),
    currency: offer.currency,
    subtotal_cents: offer.subtotal_cents,
    shipping_cents: offer.shipping_cents,
    total_cents: offer.total_cents,
    payment_method: checkout.method,
    from_cart: checkout.data.direct !== true,
  };
  // Only what makes up the order is kept, to place it unchanged on confirmation.
  const payload = { ...Object.fromEntries(CHECKOUT_KEYS.map(key => [key, checkout.data[key] ?? null])) };
  const id = crypto.randomUUID();
  const saved = await db
    .prepare(
      `INSERT INTO order_requests (id, attempt_key, request_hash, confirm_key, email, phone, language, payload, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(attempt_key) DO NOTHING`,
    )
    .bind(
      id,
      checkout.attemptKey,
      checkout.requestHash,
      randomKey(),
      checkout.customer.email,
      checkout.customer.phone,
      checkout.language,
      JSON.stringify({ ...payload, attempt_key: checkout.attemptKey }),
      JSON.stringify(summary),
      now,
    )
    .run();
  if (!saved.meta.changes) {
    // The same attempt, sent twice at once: both get the request that was saved.
    const again = await sentRequest(db, checkout);
    if (!again) throw new AppError(409, 'Comanda nu a putut fi trimisă. Reîncearcă.');
    return { request: { id: again, replayed: true } };
  }
  return { request: { id, replayed: false } };
}

type StoredRequest = {
  id: string;
  confirm_key: string;
  language: string;
  payload: string;
  summary: string;
  order_id: string | null;
  created_at: number;
};

/** A request, only with the code from its confirmation email. */
async function findRequest(db: Database, id: unknown, code: unknown) {
  if (!validImageId(id) || typeof code !== 'string' || !/^[0-9a-f]{48}$/.test(code)) return null;
  const request = await db
    .prepare(
      'SELECT id, confirm_key, language, payload, summary, order_id, created_at FROM order_requests WHERE id = ?',
    )
    .bind(id.toLowerCase())
    .first<StoredRequest>();
  return request && sameKey(request.confirm_key, code) ? request : null;
}

async function requestOrderReceipt(db: Database, request: StoredRequest): Promise<OrderReceipt | null> {
  if (!request.order_id) return null;
  const order = await db
    .prepare('SELECT id, number, access_key FROM orders WHERE id = ?')
    .bind(request.order_id)
    .first<{ id: string; number: number; access_key: string }>();
  return order ? { id: order.id, number: order.number, key: order.access_key, replayed: true } : null;
}

const requestExpired = (request: { created_at: number }, now = Date.now()) =>
  now - request.created_at >= CONFIRM_HOURS * HOUR;

export type OrderRequestView = {
  id: string;
  language: SiteLanguage;
  created_at: number;
  expired: boolean;
  /** The order once confirmed: the confirmation page then sends the buyer to it. */
  order: { id: string; key: string } | null;
  summary: RequestSummary;
  customer: Checkout['customer'];
};

/** The buyer's view of a request on the confirmation page, only with the code from the email. */
export async function getOrderRequest(db: Database, id: unknown, code: unknown): Promise<OrderRequestView | null> {
  const request = await findRequest(db, id, code);
  if (!request) return null;
  const order = await requestOrderReceipt(db, request);
  if (request.order_id && !order) return null;
  const expired = requestExpired(request);
  const data = (order || expired ? {} : JSON.parse(request.payload)) as Row;
  const value = (key: string) =>
    typeof data[key] === 'string' ? (data[key] as string).replace(/\s+/g, ' ').trim() : '';
  return {
    id: request.id,
    language: siteLanguage(request.language),
    created_at: request.created_at,
    expired,
    order: order && { id: order.id, key: order.key },
    summary: JSON.parse(request.summary) as RequestSummary,
    customer: {
      name: value('name'),
      email: value('email'),
      phone: value('phone'),
      address: value('address'),
      city: value('city'),
      county: value('county'),
      postal_code: value('postal_code'),
      note: typeof data.note === 'string' ? data.note.trim() : '',
    },
  };
}

/**
 * Places the order of a request, with the code from its confirmation email: stock, prices and limits
 * are checked again now. Confirming twice returns the same order. The request then keeps no details.
 */
export async function confirmOrderRequest(db: Database, id: unknown, code: unknown): Promise<OrderReceipt> {
  const request = await findRequest(db, id, code);
  if (!request) throw new AppError(404, 'Linkul de confirmare nu este valid. Deschide-l din nou din email.');
  const confirmed = await requestOrderReceipt(db, request);
  if (confirmed) return confirmed;
  if (request.order_id || requestExpired(request))
    throw new AppError(410, 'Linkul de confirmare a expirat. Trimite comanda din nou.');
  // The checkout_placed trigger clears the payload atomically with order creation.
  return createOrder(db, JSON.parse(request.payload), async () => {
    // Re-check inside the optimistic transaction on every retry, including concurrent corrections.
    const active = await findRequest(db, id, code);
    if (!active || active.order_id || requestExpired(active)) throw new AppError(410, 'Cererea nu mai este activă.');
  });
}

/** After a lost response: the order or the request sent from this browser's checkout attempt. */
export async function checkoutReceipt(db: Database, attemptKey: unknown, signature: unknown) {
  if (typeof attemptKey !== 'string' || typeof signature !== 'string') return {};
  const order = await db
    .prepare('SELECT id, access_key AS key, number FROM orders WHERE attempt_key = ? AND request_hash = ?')
    .bind(attemptKey, signature)
    .first<{ id: string; key: string; number: number }>();
  if (order) return { order };
  const request = await db
    .prepare(
      'SELECT id,created_at FROM order_requests WHERE attempt_key = ? AND request_hash = ? AND order_id IS NULL AND length(confirm_key)>0',
    )
    .bind(attemptKey, signature)
    .first<{ id: string; created_at: number }>();
  if (!request) return {};
  return requestExpired(request) ? { expired: true } : { request: { id: request.id } };
}

export type Order = {
  id: string;
  number: number;
  status: OrderStatus;
  delivery_min_days: number | null;
  delivery_max_days: number | null;
  customer_name: string;
  email: string;
  phone: string;
  address: string;
  city: string;
  county: string;
  postal_code: string;
  note: string;
  payment_method: PaymentMethod;
  currency: string;
  subtotal_cents: number;
  shipping_cents: number;
  total_cents: number;
  created_at: number;
  updated_at: number;
  /** The cover's current image, when the book still exists. */
  items: {
    book_id: string;
    cover: number;
    title: string;
    unit_cents: number;
    quantity: number;
    image_id: string | null;
  }[];
};

async function itemsForOrders(db: Database, rows: Row[]) {
  const groups = new Map<string, Order['items']>();
  if (!rows.length) return groups;
  const items = await db
    .prepare(
      `SELECT order_items.order_id, order_items.book_id, order_items.cover, order_items.title, order_items.unit_cents, order_items.quantity,
           CASE order_items.cover WHEN 2 THEN books.image_2_id ELSE books.image_id END AS image_id
         FROM order_items LEFT JOIN books ON books.id = order_items.book_id
         WHERE order_items.order_id IN (${rows.map(() => '?').join(',')}) ORDER BY order_items.title`,
    )
    .bind(...rows.map(row => row.id as string))
    .all<Order['items'][number] & { order_id: string }>();
  for (const { order_id, ...item } of items.results) {
    const group = groups.get(order_id) ?? [];
    group.push(item);
    groups.set(order_id, group);
  }
  return groups;
}
async function withItems(db: Database, order: Row | null): Promise<Order | null> {
  if (!order) return null;
  const items = await itemsForOrders(db, [order]);
  return listedOrder(order, items.get(order.id as string) ?? []);
}
function listedOrder(order: Row, items: Order['items']): Order {
  const { access_key: _secret, attempt_key: _attempt, request_hash: _hash, ...rest } = order;
  void _attempt;
  void _hash;
  void _secret;
  return { ...(rest as unknown as Order), items };
}

/** The customer's view of an order, only with the key from their confirmation link. */
export async function getCustomerOrder(db: Database, id: unknown, key: unknown) {
  if (!validImageId(id) || typeof key !== 'string' || !/^[0-9a-f]{48}$/.test(key)) return null;
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<Row>();
  if (!order) return null;
  return sameKey(order.access_key as string, key) ? withItems(db, order) : null;
}

export async function listOrders(db: Database, status: unknown, offset: unknown) {
  const filter = ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : null;
  const start = Math.max(0, Math.min(100000, Number(offset) || 0));
  const rows = (
    await db
      .prepare(
        `SELECT * FROM orders ${filter ? 'WHERE status = ?' : ''} ORDER BY created_at DESC, number DESC LIMIT 21 OFFSET ?`,
      )
      .bind(...(filter ? [filter, start] : [start]))
      .all<Row>()
  ).results;
  const counts = Object.fromEntries(ORDER_STATUSES.map(item => [item, 0])) as Record<OrderStatus, number>;
  for (const row of (
    await db
      .prepare('SELECT status, COUNT(*) AS count FROM orders GROUP BY status')
      .all<{ status: OrderStatus; count: number }>()
  ).results)
    counts[row.status] = row.count;
  const visible = rows.slice(0, 20);
  const items = await itemsForOrders(db, visible);
  const orders = visible.map(row => listedOrder(row, items.get(row.id as string) ?? []));
  return { orders: orders as Order[], counts, hasMore: rows.length > 20 };
}

export async function updateOrderStatus(db: Database, id: unknown, value: unknown) {
  if (!validImageId(id)) throw new AppError(400, 'Comanda este nevalidă.');
  const data = (value && typeof value === 'object' ? value : {}) as Row;
  const from = data.from as OrderStatus,
    to = data.status as OrderStatus;
  if (!ORDER_STATUSES.includes(from) || !NEXT_STATUSES[from]?.includes(to))
    throw new AppError(400, 'Schimbarea de status nu este permisă.');
  const stamp = Date.now() * 1000 + Math.floor(Math.random() * 1000);
  const statements = [
    db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?').bind(to, stamp, id, from),
  ];
  if (to === 'cancelled')
    // Put the copies back, only if this request is the one that cancelled the order.
    statements.push(
      db
        .prepare(
          `UPDATE book_shop SET stock = stock + (
             SELECT SUM(quantity) FROM order_items WHERE order_id = ? AND order_items.book_id = book_shop.book_id)
           WHERE stock IS NOT NULL
             AND book_id IN (SELECT book_id FROM order_items WHERE order_id = ?)
             AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = 'cancelled' AND updated_at = ?)`,
        )
        .bind(id, id, id, stamp),
    );
  const [changed] = (await db.batch(statements)) as { meta?: { changes?: number } }[];
  const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first<Row>();
  if (!order) throw new AppError(404, 'Comanda nu mai există.');
  // Only the request that moved the order from `from` succeeds; a stale page gets a conflict.
  if (!changed?.meta?.changes || order.status !== to)
    throw new AppError(409, 'Comanda a fost modificată între timp. Reîncarcă lista.');
  return withItems(db, order);
}

export { normalizeBookPrice };

// Only the originating checkout can request one reminder. Never extend the original deadline.
export async function resendConfirmation(db: Database, key: unknown, signature: unknown, now = Date.now()) {
  if (!validImageId(key) || typeof signature !== 'string') throw new AppError(400, 'Cerere nevalidă.');
  const result = await db
    .prepare(
      `UPDATE order_requests SET resend_at=? WHERE attempt_key=? AND request_hash=? AND order_id IS NULL AND length(confirm_key)>0 AND resend_at IS NULL AND created_at<=? AND created_at>?`,
    )
    .bind(now, key, signature, now - 120000, now - CONFIRM_HOURS * HOUR)
    .run();
  if (result.meta.changes) return { queued: true };
  const receipt = await checkoutReceipt(db, key, signature);
  if (receipt.order) return receipt;
  if (!receipt.request) throw new AppError(410, 'Cererea a expirat.');
  throw new AppError(429, 'Poți retrimite o singură dată, după două minute.');
}

export async function changeCheckout(db: Database, key: unknown, signature: unknown) {
  if (!validImageId(key) || typeof signature !== 'string') throw new AppError(400, 'Cerere nevalidă.');
  // Retain only contact fields for the existing frequency limits until the 24-hour cutoff.
  await db
    .prepare(
      "UPDATE order_requests SET confirm_key='', payload='{}' WHERE attempt_key=? AND request_hash=? AND order_id IS NULL",
    )
    .bind(key, signature)
    .run();
  return checkoutReceipt(db, key, signature);
}
