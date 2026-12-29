'use client';
// The visitor's cart, kept in this browser only until the order is placed.
import { useMemo, useSyncExternalStore } from 'react';
import type { SiteLanguage } from './poem-types';
import { pick } from './site-language';
import { MAX_CART_LINES, MAX_ITEM_QUANTITY } from './shop';

export type CartItem = { book_id: string; cover: 1 | 2; quantity: number };
const KEY = 'poetio-cart';
const EVENT = 'poetio-cart-change';

const valid = (item: unknown): item is CartItem => {
  const data = item as CartItem;
  return (
    Boolean(data) &&
    typeof data.book_id === 'string' &&
    (data.cover === 1 || data.cover === 2) &&
    Number.isInteger(data.quantity) &&
    data.quantity >= 1 &&
    data.quantity <= MAX_ITEM_QUANTITY
  );
};

function read(raw: string | null): CartItem[] | null {
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) && value.length <= MAX_CART_LINES && value.every(valid) ? value : null;
  } catch {
    return null;
  }
}

function raw() {
  try {
    return localStorage.getItem(KEY) ?? '[]';
  } catch {
    return null;
  }
}

export function writeCart(items: CartItem[]): boolean {
  if (items.length > MAX_CART_LINES || !items.every(valid)) return false;
  try {
    const value = JSON.stringify(items);
    localStorage.setItem(KEY, value);
    if (localStorage.getItem(KEY) !== value) return false;
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(EVENT));
  return true;
}

export type CartResult = 'added' | 'full' | 'quantity' | 'stock' | 'storage';

export function addToCart(item: CartItem, stock: number | null = null): CartResult {
  const items = read(raw());
  if (!items) return 'storage';
  const copies = items.filter(entry => entry.book_id === item.book_id);
  const existing = copies.find(entry => entry.cover === item.cover);
  if (!existing && items.length >= MAX_CART_LINES) return 'full';
  if (!valid(item) || (existing?.quantity ?? 0) + item.quantity > MAX_ITEM_QUANTITY) return 'quantity';
  // Both covers draw on the same book stock. Checkout rechecks it on the server.
  if (stock !== null && cartCount(copies) + item.quantity > stock) return 'stock';
  if (existing) existing.quantity += item.quantity;
  else items.push(item);
  return writeCart(items) ? 'added' : 'storage';
}

export function cartError(reason: Exclude<CartResult, 'added'>, language: SiteLanguage) {
  switch (reason) {
    case 'full':
      return pick(
        language,
        `Coșul este plin. Poți avea cel mult ${MAX_CART_LINES} variante diferite.`,
        `Your cart is full. You can have up to ${MAX_CART_LINES} different variants.`,
        `Panier plein. La limite est de ${MAX_CART_LINES} variantes différentes.`,
        `Der Warenkorb ist voll. Sie können bis zu ${MAX_CART_LINES} verschiedene Varianten hinzufügen.`,
        `El carrito está lleno. Puedes tener hasta ${MAX_CART_LINES} variantes distintas.`,
        `Il carrello è pieno. Puoi avere fino a ${MAX_CART_LINES} varianti diverse.`,
      );
    case 'quantity':
      return pick(
        language,
        `Poți avea în coș cel mult ${MAX_ITEM_QUANTITY} exemplare din această variantă.`,
        `You can have up to ${MAX_ITEM_QUANTITY} copies of this variant in your cart.`,
        `Le panier peut contenir jusqu’à ${MAX_ITEM_QUANTITY} exemplaires de cette variante.`,
        `Sie können bis zu ${MAX_ITEM_QUANTITY} Exemplare dieser Variante im Warenkorb haben.`,
        `Puedes tener hasta ${MAX_ITEM_QUANTITY} ejemplares de esta variante en el carrito.`,
        `Puoi avere fino a ${MAX_ITEM_QUANTITY} copie di questa variante nel carrello.`,
      );
    case 'stock':
      return pick(
        language,
        'Împreună cu exemplarele din coș, cantitatea aleasă depășește stocul disponibil.',
        'Including copies already in your cart, the quantity exceeds available stock.',
        'Avec les exemplaires déjà dans le panier, la quantité dépasse le stock disponible.',
        'Zusammen mit den Exemplaren im Warenkorb übersteigt die Menge den verfügbaren Bestand.',
        'Con los ejemplares del carrito, la cantidad supera las existencias disponibles.',
        'Con le copie già nel carrello, la quantità supera la disponibilità.',
      );
    case 'storage':
      return pick(
        language,
        'Coșul nu a putut fi actualizat. Verifică stocarea în browser.',
        'Could not update your cart. Check your browser storage.',
        'Impossible de mettre à jour le panier. Vérifiez le stockage du navigateur.',
        'Der Warenkorb konnte nicht aktualisiert werden. Prüfen Sie den Browserspeicher.',
        'No se pudo actualizar el carrito. Revisa el almacenamiento del navegador.',
        'Impossibile aggiornare il carrello. Verifica lo spazio di archiviazione del browser.',
      );
  }
}

export const clearCart = () => writeCart([]);

/** Empties the cart once its order is confirmed: only when it holds exactly the books ordered. */
export function clearOrderedCart(ordered: CartItem[]) {
  const key = (items: CartItem[]) =>
    items
      .map(item => `${item.book_id.toLowerCase()}:${item.cover}:${item.quantity}`)
      .sort()
      .join(',');
  const current = read(raw());
  if (current && key(current) === key(ordered)) clearCart();
}

function subscribe(change: () => void) {
  window.addEventListener('storage', change);
  window.addEventListener(EVENT, change);
  return () => {
    window.removeEventListener('storage', change);
    window.removeEventListener(EVENT, change);
  };
}

/** The cart, updated across components and tabs. Empty while the page is rendered on the server. */
export function useStoredCart() {
  const text = useSyncExternalStore(subscribe, raw, () => '[]');
  return useMemo(() => read(text), [text]);
}

const empty: CartItem[] = [];
export function useCart() {
  return useStoredCart() ?? empty;
}

export const cartCount = (items: CartItem[]) => items.reduce((sum, item) => sum + item.quantity, 0);
