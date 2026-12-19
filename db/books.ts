import { AppError, isOwnerEmail } from '../lib/access';
import { validImageId, requireAvailableImage } from './images';
import { validateRevision, type Database } from './poems';
import { getBookFile } from './book-files';
import { bookPurchaseUrl, type Book, type BookInput, type BookWithCommentCount } from '../lib/book-types';
import { requireReadyBook, type BookValidator } from './book-validation';
import { normalizeBookPrice } from '../lib/book-price';

export function validateBookId(id: unknown): asserts id is string {
  if (!validImageId(id)) throw new AppError(400, 'Identificatorul cărții este nevalid.');
}
export function validateBook(value: unknown, current?: Book | null): BookInput {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new AppError(400, 'Completează datele cărții.');
  const data = value as Record<string, unknown>;
  const read = (key: string, max: number, label: string, required = false) => {
    if (typeof data[key] !== 'string') throw new AppError(400, `${label}: valoare nevalidă.`);
    const text = data[key].replace(/\r\n?/g, '\n').trim();
    if (required && !text) throw new AppError(400, `Completează câmpul „${label}”.`);
    if (text.length > max) throw new AppError(400, `${label}: maximum ${max} de caractere.`);
    return text;
  };
  validateBookId(data.file_id);
  if (data.image_id != null && !validImageId(data.image_id))
    throw new AppError(400, 'Coperta selectată este nevalidă.');
  const second = data.image_2_id === undefined ? (current?.image_2_id ?? null) : data.image_2_id;
  if (second != null && !validImageId(second)) throw new AppError(400, 'Coperta 2 selectată este nevalidă.');
  const purchase = (key: 'purchase_url_1' | 'purchase_url_2', number: number) => {
    const value = data[key] === undefined ? (current?.[key] ?? null) : data[key];
    if (value == null || (typeof value === 'string' && !value.trim())) return null;
    const url = bookPurchaseUrl(value);
    if (!url)
      throw new AppError(
        400,
        `Linkul de achiziție pentru coperta ${number} trebuie să fie o adresă completă HTTP sau HTTPS, de maximum 2048 de caractere.`,
      );
    return url;
  };
  const purchase_url_1 = purchase('purchase_url_1', 1),
    purchase_url_2 = purchase('purchase_url_2', 2);
  // A price puts the cover on sale in Poetio's own shop; old purchase links are only kept.
  const price = (key: 'price_1' | 'price_2', number: number) => {
    const value = normalizeBookPrice(data[key] === undefined ? (current?.[key] ?? null) : data[key]);
    if (value === undefined)
      throw new AppError(
        400,
        `Prețul pentru coperta ${number} trebuie să fie o sumă, de exemplu 10,00, urmată de RON, EUR, USD sau GBP.`,
      );
    return value;
  };
  return {
    title: read('title', 180, 'Titlu', true),
    author: read('author', 120, 'Autor'),
    description: read('description', 5000, 'Descriere'),
    file_id: data.file_id,
    image_id: (data.image_id as string | null) ?? null,
    image_2_id: second as string | null,
    purchase_url_1,
    purchase_url_2,
    price_1: price('price_1', 1),
    price_2: price('price_2', 2),
  };
}
async function requireFile(db: Database, id: string, validator?: BookValidator) {
  const file = await getBookFile(db, id);
  if (!file || !isOwnerEmail(file.owner_email)) throw new AppError(400, 'Încarcă fișierul PDF înainte de salvare.');
  await requireReadyBook(file, validator);
}
export async function listBooks(
  db: Database,
): Promise<(BookWithCommentCount & { sold_out: number; book_language: string })[]> {
  return (
    await db
      .prepare(
        `SELECT books.*, coalesce(book_shop.sale_disabled, 0) AS sale_disabled, coalesce(book_shop.language,'') AS book_language, coalesce(book_shop.stock = 0, 0) AS sold_out, (SELECT COUNT(*) FROM book_comments WHERE book_id = books.id AND status = 'approved') AS comment_count
    FROM books LEFT JOIN book_shop ON book_shop.book_id = books.id ORDER BY books.created_at DESC, books.id DESC`,
      )
      .all<BookWithCommentCount & { sold_out: number; book_language: string }>()
  ).results;
}
export function getBook(db: Database, id: string) {
  return db
    .prepare(
      `SELECT books.*, coalesce(book_shop.sale_disabled, 0) AS sale_disabled
     FROM books LEFT JOIN book_shop ON book_shop.book_id = books.id WHERE books.id = ?`,
    )
    .bind(id)
    .first<Book>();
}
const matches = (book: Book, input: BookInput) =>
  (
    [
      'title',
      'author',
      'description',
      'file_id',
      'image_id',
      'image_2_id',
      'purchase_url_1',
      'purchase_url_2',
      'price_1',
      'price_2',
    ] as const
  ).every(key => (book[key] ?? null) === (input[key] ?? null));

export async function createBook(db: Database, id: string, value: unknown, validator?: BookValidator) {
  validateBookId(id);
  const input = validateBook(value);
  await requireFile(db, input.file_id, validator);
  await requireAvailableImage(db, input.image_id);
  await requireAvailableImage(db, input.image_2_id);
  const now = Date.now();
  await db
    .prepare(
      'INSERT INTO books (id, title, author, description, file_id, image_id, image_2_id, purchase_url_1, purchase_url_2, price_1, price_2, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?) ON CONFLICT(id) DO NOTHING',
    )
    .bind(
      id,
      input.title,
      input.author,
      input.description,
      input.file_id,
      input.image_id,
      input.image_2_id,
      input.purchase_url_1,
      input.purchase_url_2,
      input.price_1,
      input.price_2,
      now,
      now,
    )
    .run();
  const book = await getBook(db, id);
  if (!book || !matches(book, input))
    throw new AppError(409, 'Cartea a fost deja salvată cu alt conținut. Reîncarcă lista.');
  return book;
}
export async function updateBook(
  db: Database,
  id: string,
  revision: number,
  value: unknown,
  validator?: BookValidator,
) {
  validateBookId(id);
  validateRevision(revision);
  const input = validateBook(value, await getBook(db, id));
  await requireFile(db, input.file_id, validator);
  await requireAvailableImage(db, input.image_id);
  await requireAvailableImage(db, input.image_2_id);
  const result = await db
    .prepare(
      'UPDATE books SET title = ?, author = ?, description = ?, file_id = ?, image_id = ?, image_2_id = ?, purchase_url_1 = ?, purchase_url_2 = ?, price_1 = ?, price_2 = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?',
    )
    .bind(
      input.title,
      input.author,
      input.description,
      input.file_id,
      input.image_id,
      input.image_2_id,
      input.purchase_url_1,
      input.purchase_url_2,
      input.price_1,
      input.price_2,
      Date.now(),
      id,
      revision,
    )
    .run();
  const book = await getBook(db, id);
  if (!book) throw new AppError(404, 'Cartea a fost ștearsă. Datele introduse rămân în formular.');
  if (!result.meta.changes && !(book.revision === revision + 1 && matches(book, input)))
    throw new AppError(409, 'Cartea a fost modificată în altă pagină. Copiază datele introduse, apoi reîncarcă lista.');
  return book;
}
export async function deleteBook(db: Database, id: string, revision: number) {
  validateBookId(id);
  validateRevision(revision);
  const result = await db.prepare('DELETE FROM books WHERE id = ? AND revision = ?').bind(id, revision).run();
  if (!result.meta.changes && (await getBook(db, id)))
    throw new AppError(409, 'Cartea a fost modificată între timp. Reîncarcă lista înainte de ștergere.');
}
