import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const poemImages = sqliteTable('poem_images', {
  id: text('id').primaryKey(),
  objectKey: text('object_key').notNull(),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  contentHash: text('content_hash').notNull(),
  ownerEmail: text('owner_email').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const poemAudio = sqliteTable('poem_audio', {
  id: text('id').primaryKey(),
  objectKey: text('object_key').notNull(),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  contentHash: text('content_hash').notNull(),
  ownerEmail: text('owner_email').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const poems = sqliteTable(
  'poems',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    theme: text('theme').notNull().default(''),
    content: text('content').notNull(),
    sourceLanguage: text('source_language').notNull().default('ro'),
    translatedTitle: text('translated_title'),
    translatedTheme: text('translated_theme'),
    translatedContent: text('translated_content'),
    translationProvenance: text('translation_provenance'),
    // The French, German and Spanish versions, shown when the site is in that language (besides translated_*).
    frTitle: text('fr_title'),
    frTheme: text('fr_theme'),
    frContent: text('fr_content'),
    frProvenance: text('fr_provenance'),
    deTitle: text('de_title'),
    deTheme: text('de_theme'),
    deContent: text('de_content'),
    deProvenance: text('de_provenance'),
    esTitle: text('es_title'),
    esTheme: text('es_theme'),
    esContent: text('es_content'),
    esProvenance: text('es_provenance'),
    itTitle: text('it_title'),
    itTheme: text('it_theme'),
    itContent: text('it_content'),
    itProvenance: text('it_provenance'),
    imageId: text('image_id').references(() => poemImages.id),
    audioRoId: text('audio_ro_id').references(() => poemAudio.id),
    audioEnId: text('audio_en_id').references(() => poemAudio.id),
    audioFrId: text('audio_fr_id').references(() => poemAudio.id),
    audioDeId: text('audio_de_id').references(() => poemAudio.id),
    audioEsId: text('audio_es_id').references(() => poemAudio.id),
    audioItId: text('audio_it_id').references(() => poemAudio.id),
    revision: integer('revision').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  table => [
    index('idx_poems_collection_order').on(table.createdAt, table.id),
    index('idx_poems_image_id').on(table.imageId),
    index('idx_poems_audio_ro_id').on(table.audioRoId),
    index('idx_poems_audio_en_id').on(table.audioEnId),
    index('idx_poems_audio_fr_id').on(table.audioFrId),
    index('idx_poems_audio_de_id').on(table.audioDeId),
    index('idx_poems_audio_es_id').on(table.audioEsId),
    index('idx_poems_audio_it_id').on(table.audioItId),
  ],
);

export const poemComments = sqliteTable(
  'poem_comments',
  {
    id: text('id').primaryKey(),
    poemId: text('poem_id')
      .notNull()
      .references(() => poems.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    content: text('content').notNull(),
    createdAt: integer('created_at').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'hidden'] })
      .notNull()
      .default('pending'),
    revision: integer('revision').notNull().default(1),
    moderatedAt: integer('moderated_at'),
  },
  table => [
    index('idx_poem_comments_status_created').on(table.status, table.createdAt, table.id),
    index('idx_poem_comments_poem_created').on(table.poemId, table.createdAt, table.id),
  ],
);

export const aboutComments = sqliteTable(
  'about_comments',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    content: text('content').notNull(),
    createdAt: integer('created_at').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'hidden'] })
      .notNull()
      .default('pending'),
    revision: integer('revision').notNull().default(1),
    moderatedAt: integer('moderated_at'),
  },
  table => [
    index('idx_about_comments_status_created').on(table.status, table.createdAt, table.id),
    index('idx_about_comments_created').on(table.createdAt, table.id),
  ],
);

export const collectionMeta = sqliteTable('collection_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const videoFiles = sqliteTable('video_files', {
  id: text('id').primaryKey(),
  objectKey: text('object_key').notNull(),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  contentHash: text('content_hash').notNull(),
  ownerEmail: text('owner_email').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const videos = sqliteTable(
  'videos',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    author: text('author').notNull().default(''),
    description: text('description').notNull().default(''),
    contentLanguage: text('content_language').notNull().default('ro'),
    audioLanguage: text('audio_language').notNull().default('ro'),
    themes: text('themes').notNull().default('[]'),
    subtitleText: text('subtitle_text').notNull().default(''),
    subtitleLanguage: text('subtitle_language').notNull().default('ro'),
    fileId: text('file_id')
      .notNull()
      .references(() => videoFiles.id),
    revision: integer('revision').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  table => [index('idx_videos_file_id').on(table.fileId)],
);

export const videoComments = sqliteTable(
  'video_comments',
  {
    id: text('id').primaryKey(),
    videoId: text('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    content: text('content').notNull(),
    createdAt: integer('created_at').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'hidden'] })
      .notNull()
      .default('pending'),
    revision: integer('revision').notNull().default(1),
    moderatedAt: integer('moderated_at'),
  },
  table => [
    index('idx_video_comments_status_created').on(table.status, table.createdAt, table.id),
    index('idx_video_comments_video_created').on(table.videoId, table.createdAt, table.id),
  ],
);

export const bookFiles = sqliteTable('book_files', {
  id: text('id').primaryKey(),
  objectKey: text('object_key').notNull(),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  byteSize: integer('byte_size').notNull(),
  contentHash: text('content_hash').notNull(),
  ownerEmail: text('owner_email').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const books = sqliteTable(
  'books',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    author: text('author').notNull().default(''),
    description: text('description').notNull().default(''),
    fileId: text('file_id')
      .notNull()
      .references(() => bookFiles.id),
    imageId: text('image_id').references(() => poemImages.id),
    image2Id: text('image_2_id').references(() => poemImages.id),
    purchaseUrl1: text('purchase_url_1'),
    purchaseUrl2: text('purchase_url_2'),
    price1: text('price_1'),
    price2: text('price_2'),
    revision: integer('revision').notNull().default(1),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  table => [
    index('idx_books_file_id').on(table.fileId),
    index('idx_books_image_id').on(table.imageId),
    index('idx_books_image_2_id').on(table.image2Id),
  ],
);

export const bookPageTexts = sqliteTable(
  'book_page_texts',
  {
    fileId: text('file_id')
      .notNull()
      .references(() => bookFiles.id, { onDelete: 'cascade' }),
    page: integer('page').notNull(),
    content: text('content').notNull(),
    language: text('language').notNull().default('und'),
    revision: integer('revision').notNull().default(1),
    updatedAt: integer('updated_at').notNull(),
  },
  table => [primaryKey({ columns: [table.fileId, table.page] })],
);

export const bookComments = sqliteTable(
  'book_comments',
  {
    id: text('id').primaryKey(),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    content: text('content').notNull(),
    createdAt: integer('created_at').notNull(),
    status: text('status', { enum: ['pending', 'approved', 'hidden'] })
      .notNull()
      .default('pending'),
    revision: integer('revision').notNull().default(1),
    moderatedAt: integer('moderated_at'),
  },
  table => [
    index('idx_book_comments_status_created').on(table.status, table.createdAt, table.id),
    index('idx_book_comments_book_created').on(table.bookId, table.createdAt, table.id),
  ],
);

// No foreign key to published records: history survives removal from a collection.
export const contentHistory = sqliteTable(
  'content_history',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').notNull(),
    entityId: text('entity_id').notNull(),
    revision: integer('revision').notNull(),
    event: text('event').notNull(),
    title: text('title').notNull(),
    snapshot: text('snapshot').notNull(),
    recordedAt: integer('recorded_at').notNull(),
  },
  table => [index('idx_content_history_entity').on(table.kind, table.entityId, table.id)],
);

export const contentDrafts = sqliteTable(
  'content_drafts',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    entityId: text('entity_id').notNull(),
    title: text('title').notNull(),
    snapshot: text('snapshot').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  table => [
    index('idx_content_drafts_created').on(table.kind, table.createdAt, table.id),
    index('idx_content_drafts_entity').on(table.kind, table.entityId, table.createdAt, table.id),
  ],
);

// Materialized projections; custom migration triggers maintain the FTS5 indexes.
export const searchFoldCharacters = sqliteTable('search_fold_characters', {
  letter: text('letter').primaryKey().notNull(),
  replacement: text('replacement').notNull(),
});

export const poemSearchPending = sqliteTable('poem_search_pending', {
  poemId: text('poem_id')
    .primaryKey()
    .notNull()
    .references(() => poems.id, { onDelete: 'cascade' }),
  token: text('token').notNull(),
});

export const poemSearch = sqliteTable('poem_search', {
  poemId: text('poem_id')
    .primaryKey()
    .references(() => poems.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  author: text('author').notNull(),
  theme: text('theme').notNull(),
  content: text('content').notNull(),
  translatedTitle: text('translated_title').notNull(),
  translatedTheme: text('translated_theme').notNull(),
  translatedContent: text('translated_content').notNull(),
  frTitle: text('fr_title').notNull().default(''),
  frTheme: text('fr_theme').notNull().default(''),
  frContent: text('fr_content').notNull().default(''),
  deTitle: text('de_title').notNull().default(''),
  deTheme: text('de_theme').notNull().default(''),
  deContent: text('de_content').notNull().default(''),
  esTitle: text('es_title').notNull().default(''),
  esTheme: text('es_theme').notNull().default(''),
  esContent: text('es_content').notNull().default(''),
  itTitle: text('it_title').notNull().default(''),
  itTheme: text('it_theme').notNull().default(''),
  itContent: text('it_content').notNull().default(''),
});

export const bookSearchPages = sqliteTable(
  'book_search_pages',
  {
    fileId: text('file_id')
      .notNull()
      .references(() => bookFiles.id, { onDelete: 'cascade' }),
    page: integer('page').notNull(),
    content: text('content').notNull(),
    searchText: text('search_text').notNull(),
    source: text('source').notNull(),
    revision: integer('revision').notNull(),
  },
  table => [primaryKey({ columns: [table.fileId, table.page] })],
);

export const bookSearchState = sqliteTable('book_search_state', {
  fileId: text('file_id')
    .primaryKey()
    .references(() => bookFiles.id, { onDelete: 'cascade' }),
  pages: integer('pages').notNull(),
  scanned: integer('scanned').notNull().default(0),
  status: text('status').notNull().default('preparing'),
  updatedAt: integer('updated_at').notNull(),
});

// Shop: books sold directly on Poetio. Stock lives apart from the editorial book row,
// so orders never touch the book's history.
export const bookShop = sqliteTable(
  'book_shop',
  {
    bookId: text('book_id')
      .primaryKey()
      .references(() => books.id, { onDelete: 'cascade' }),
    stock: integer('stock'),
    language: text('language').notNull().default(''),
    saleDisabled: integer('sale_disabled', { mode: 'boolean' }).notNull().default(false),
  },
  table => [
    check('book_shop_stock_not_negative', sql`${table.stock} IS NULL OR ${table.stock} >= 0`),
    check('book_shop_sale_disabled', sql`${table.saleDisabled} IN (0, 1)`),
  ],
);

export const shopSettings = sqliteTable('shop_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const orders = sqliteTable(
  'orders',
  {
    id: text('id').primaryKey(),
    number: integer('number').notNull().unique(),
    accessKey: text('access_key').notNull(),
    attemptKey: text('attempt_key').unique(),
    requestHash: text('request_hash'),
    language: text('language').notNull().default('ro'),
    deliveryMin: integer('delivery_min_days'),
    deliveryMax: integer('delivery_max_days'),
    status: text('status').notNull().default('new'),
    customerName: text('customer_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    address: text('address').notNull(),
    city: text('city').notNull(),
    county: text('county').notNull(),
    postalCode: text('postal_code').notNull(),
    note: text('note').notNull().default(''),
    paymentMethod: text('payment_method').notNull(),
    currency: text('currency').notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    shippingCents: integer('shipping_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  table => [index('idx_orders_created_at').on(table.createdAt)],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    orderId: text('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    bookId: text('book_id').notNull(),
    cover: integer('cover').notNull(),
    title: text('title').notNull(),
    unitCents: integer('unit_cents').notNull(),
    quantity: integer('quantity').notNull(),
  },
  table => [primaryKey({ columns: [table.orderId, table.bookId, table.cover] })],
);

// Orders sent from the checkout but not yet confirmed from the email sent to the address typed in.
// They reserve no stock and become orders only on confirmation (db/shop.ts confirmOrderRequest);
// scripts/notify-comments.py sends the confirmation email, in seq order. Rows are deleted after
// REQUEST_KEEP_HOURS (lib/shop.ts), contact fields are needed for frequency limits for the first 24 hours only.
export const orderRequests = sqliteTable(
  'order_requests',
  {
    // Only ever grows, even after deletions: the email queue's cursor.
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    attemptKey: text('attempt_key').notNull().unique(),
    requestHash: text('request_hash').notNull(),
    confirmKey: text('confirm_key').notNull(),
    resendAt: integer('resend_at'),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    language: text('language').notNull().default('ro'),
    // The checkout as sent, to place the order on confirmation; '{}' once confirmed.
    payload: text('payload').notNull(),
    // Books, quantities and totals from the server's quote: what the email may show.
    summary: text('summary').notNull(),
    orderId: text('order_id'),
    createdAt: integer('created_at').notNull(),
  },
  table => [index('idx_order_requests_created_at').on(table.createdAt)],
);

// Page views of the public site, for /admin/vizite. The IP address and browser
// string are cleared after VISIT_IP_RETENTION_DAYS (lib/visits.ts); the page,
// time and approximate place stay for long-term statistics.
export const visits = sqliteTable(
  'visits',
  {
    id: integer('id').primaryKey(),
    createdAt: integer('created_at').notNull(),
    sessionId: text('session_id').notNull(),
    // SHA-256 of IP and browser string; the session id after the IP is cleared.
    visitor: text('visitor').notNull(),
    ip: text('ip'),
    userAgent: text('user_agent'),
    path: text('path').notNull(),
    referrer: text('referrer').notNull().default(''),
    language: text('language').notNull().default(''),
    country: text('country').notNull().default(''),
    region: text('region').notNull().default(''),
    city: text('city').notNull().default(''),
    device: text('device').notNull().default(''),
    browser: text('browser').notNull().default(''),
    os: text('os').notNull().default(''),
  },
  table => [
    index('idx_visits_created_at').on(table.createdAt),
    index('idx_visits_visitor').on(table.visitor, table.createdAt),
    index('idx_visits_ip').on(table.ip, table.createdAt),
    index('idx_visits_session').on(table.sessionId, table.createdAt),
    index('idx_visits_identified')
      .on(table.createdAt)
      .where(sql`${table.ip} IS NOT NULL`),
  ],
);

// No customer fields or access codes. Keep closed cohorts after checkout payloads expire.
export const checkoutCounts = sqliteTable(
  'checkout_counts',
  {
    seq: integer('seq').primaryKey(),
    createdAt: integer('created_at').notNull(),
    confirmed: integer('confirmed').notNull().default(0),
  },
  t => [index('idx_checkout_time').on(t.createdAt)],
);

export const readingEvents = sqliteTable(
  'reading_events',
  {
    id: integer('id').primaryKey(),
    createdAt: integer('created_at').notNull(),
    sessionId: text('session_id').notNull(),
    kind: text('kind').notNull(),
    item: text('item').notNull(),
    language: text('language').notNull(),
  },
  t => [index('idx_reading_time').on(t.createdAt), index('idx_reading_session').on(t.sessionId, t.createdAt)],
);

// Reader credentials are independent of the owner authenticated by nginx.
export const readers = sqliteTable('readers', {
  id: text('id').primaryKey(),
  username: text('username').notNull(),
  nameKey: text('name_key').notNull().unique(),
  paidAt: integer('paid_at'),
  verifiedAt: integer('verified_at'),
  familyName: text('family_name'),
  givenName: text('given_name'),
  passwordHash: text('password_hash').notNull(),
  recoveryHash: text('recovery_hash').notNull(),
  createdAt: integer('created_at').notNull(),
});
export const readerConversionEvents = sqliteTable(
  'reader_conversion_events',
  {
    id: text('id').primaryKey(),
    type: text('type', {
      enum: ['signup', 'checkout_started', 'checkout_abandoned', 'payment_confirmed', 'payment_refunded'],
    }).notNull(),
    created: integer('created').notNull(),
  },
  table => [
    check(
      'reader_conversion_event_type',
      sql`${table.type} in ('signup','checkout_started','checkout_abandoned','payment_confirmed','payment_refunded')`,
    ),
    index('reader_conversion_events_created_type').on(table.created, table.type),
  ],
);
export const readerSessions = sqliteTable(
  'reader_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    readerId: text('reader_id')
      .notNull()
      .references(() => readers.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
  },
  t => [index('idx_reader_sessions_expiry').on(t.expiresAt), index('idx_reader_sessions_user').on(t.readerId)],
);
export const readerFavorites = sqliteTable(
  'reader_favorites',
  {
    readerId: text('reader_id')
      .notNull()
      .references(() => readers.id, { onDelete: 'cascade' }),
    poemId: text('poem_id')
      .notNull()
      .references(() => poems.id, { onDelete: 'cascade' }),
    savedAt: integer('saved_at').notNull(),
  },
  t => [primaryKey({ columns: [t.readerId, t.poemId] }), index('idx_reader_favorites_poem').on(t.poemId)],
);

// Signing secrets never belong in the public shop settings.
export const stripeSettings = sqliteTable('stripe_settings', {
  mode: text('mode').primaryKey(),
  url: text('url').notNull(),
  linkId: text('link_id').notNull(),
  apiKey: text('api_key'),
  verificationKey: text('verification_key'),
  secret: text('secret').notNull(),
  enabled: integer('enabled').notNull(),
});

export const stripeTrials = sqliteTable('stripe_trials', {
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  reference: text('reference').notNull().unique(),
  paidAt: integer('paid_at'),
});

export const stripePayments = sqliteTable(
  'stripe_payments',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    mode: text('mode').notNull(),
    source: text('source').notNull().default('stripe'),
    intent: text('intent'),
    refunded: integer('refunded').notNull().default(0),
    duplicate: integer('duplicate').notNull().default(0),
    eventId: text('event_id').notNull().unique(),
    sessionId: text('session_id').notNull().unique(),
    readerId: text('reader_id').references(() => readers.id, { onDelete: 'set null' }),
    trial: text('trial').references(() => stripeTrials.reference),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    confirmedAt: integer('confirmed_at').notNull(),
  },
  table => [
    index('stripe_payment_intent').on(table.intent),
    index('stripe_payment_reader').on(table.readerId, table.seq),
    index('stripe_payment_mode').on(table.mode, table.seq),
    check(
      'payment_environment',
      sql`(${table.mode}='live' and ${table.trial} is null) or (${table.mode} in ('test','simulation') and ${table.readerId} is null and ${table.trial} is not null)`,
    ),
  ],
);

export const readerCodes = sqliteTable(
  'reader_codes',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    id: text('id').notNull().unique(),
    readerId: text('reader_id')
      .notNull()
      .references(() => readers.id, { onDelete: 'cascade' }),
    purpose: text('purpose').notNull(),
    created: integer('created').notNull(),
    attempts: integer('attempts').notNull().default(0),
  },
  t => [index('reader_codes_lookup').on(t.readerId, t.purpose)],
);
export const checkouts = sqliteTable('checkouts', {
  readerId: text('reader_id')
    .primaryKey()
    .references(() => readers.id, { onDelete: 'cascade' }),
  id: text('id').notNull().unique(),
  state: text('state').notNull(),
  created: integer('created').notNull(),
  session: text('session'),
  url: text('url'),
});
export const stripeRefunds = sqliteTable(
  'stripe_refunds',
  {
    id: text('id').primaryKey(),
    intent: text('intent').notNull(),
    amount: integer('amount').notNull(),
    status: text('status').notNull(),
  },
  t => [
    index('stripe_refunds_intent').on(t.intent),
    check('stripe_refund_amount', sql`${t.amount} between 1 and 5000`),
    check('stripe_refund_status', sql`${t.status} in ('pending','requires_action','succeeded','failed','canceled')`),
  ],
);
export const readerRefunds = sqliteTable('reader_refunds', {
  legacyAmount: integer('legacy_amount').notNull().default(0),
  revokedAt: integer('revoked_at'),
  intent: text('intent').primaryKey(),
  amount: integer('amount').notNull(),
});
export const readerGifts = sqliteTable('reader_gifts', {
  digest: text('digest').primaryKey(),
  expires: integer('expires').notNull(),
  used: integer('used'),
});
export const readerLibrary = sqliteTable('reader_library', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  title: text('title').notNull(),
  author: text('author').notNull(),
  body: text('body').notNull(),
  created: integer('created').notNull(),
});
export const readerTracks = sqliteTable(
  'reader_tracks',
  {
    seq: integer('seq').primaryKey({ autoIncrement: true }),
    readerId: text('reader_id')
      .notNull()
      .references(() => readers.id, { onDelete: 'cascade' }),
    list: text('list').notNull(),
    audioId: text('audio_id')
      .notNull()
      .references(() => poemAudio.id, { onDelete: 'cascade' }),
  },
  t => [index('reader_tracks_user').on(t.readerId, t.list)],
);
