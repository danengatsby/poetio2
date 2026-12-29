import type { PublicShop } from './shop';
import type { Book } from './book-types';
import { normalizeBookPrice } from './book-price';

export type CoverNumber = 1 | 2;

/** The covers sold on Poetio: those with a price. */
export type SaleVariant = { cover: CoverNumber; price: string };
export function saleVariants(book: Partial<Pick<Book, 'price_1' | 'price_2'>>, currency?: string): SaleVariant[] {
  return (
    [
      [1, book.price_1],
      [2, book.price_2],
    ] as const
  ).flatMap(([cover, value]) => {
    const price = normalizeBookPrice(value);
    return price && (!currency || price.endsWith(' ' + currency)) ? [{ cover, price }] : [];
  });
}

export function availableOffers(book: Book, shop: PublicShop, soldOut: boolean): SaleVariant[] {
  return shop.ready && !book.sale_disabled && !soldOut ? saleVariants(book, shop.currency) : [];
}

export function bookCovers(book: Pick<Book, 'image_id' | 'image_2_id'>) {
  return [
    { cover: 1 as CoverNumber, id: book.image_id },
    { cover: 2 as CoverNumber, id: book.image_2_id },
  ].filter((item): item is { cover: CoverNumber; id: string } => Boolean(item.id));
}

export function bookSalePath(id: string, cover?: CoverNumber) {
  return `/carti/${encodeURIComponent(id)}/cumpara${cover ? `?coperta=${cover}` : ''}`;
}

/** An explicit choice is never replaced with a different cover, even for an outdated link. */
export function saleCover(value: unknown, available: CoverNumber[]): CoverNumber | null {
  const asked = value === '1' ? 1 : value === '2' ? 2 : null;
  return asked ?? available[0] ?? null;
}
