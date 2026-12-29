import test from 'node:test';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';

const { addToCart, clearOrderedCart } = await tsImport('../lib/cart.ts', import.meta.url);
const { guestFavoritesKey, readGuestFavorites, removeGuestFavorites, MAX_IMPORTED_FAVORITES } = await tsImport(
  '../app/local-favorites.ts',
  import.meta.url,
);

function browser(t) {
  const values = new Map();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  for (const [key, value] of Object.entries({ localStorage: storage, window: new EventTarget() })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  return storage;
}

test('confirming the first 40 of 45 guest favourites preserves all five others', t => {
  const storage = browser(t);
  const ids = Array.from({ length: 45 }, () => crypto.randomUUID());
  storage.setItem(guestFavoritesKey, JSON.stringify(ids));
  const pending = readGuestFavorites().slice(0, MAX_IMPORTED_FAVORITES);
  assert.equal(pending.length, 40);
  removeGuestFavorites(pending);
  assert.deepEqual(JSON.parse(storage.getItem(guestFavoritesKey)), ids.slice(40));
});

test('partial confirmation preserves changes in another tab and unreadable data', t => {
  const storage = browser(t);
  storage.setItem(guestFavoritesKey, JSON.stringify(['a', 'b', 'a', 'c']));
  const pending = readGuestFavorites();
  assert.deepEqual(pending, ['a', 'b', 'c']);
  storage.setItem(guestFavoritesKey, JSON.stringify(['new', 'a', 'b', 'c']));
  removeGuestFavorites([pending[1]]);
  assert.deepEqual(readGuestFavorites(), ['new', 'a', 'c']);
  storage.setItem(guestFavoritesKey, '[');
  removeGuestFavorites(pending);
  assert.equal(storage.getItem(guestFavoritesKey), '[');
});

test('the cart rejects partial increments and counts stock across covers', t => {
  const storage = browser(t);
  const item = { book_id: crypto.randomUUID(), cover: 1, quantity: 9 };
  assert.equal(addToCart(item), 'added');
  assert.equal(addToCart({ ...item, quantity: 2 }), 'quantity');
  assert.equal(addToCart({ ...item, cover: 2, quantity: 2 }, 10), 'stock');
  assert.deepEqual(JSON.parse(storage.getItem('poetio-cart')), [item]);
  assert.equal(addToCart({ ...item, quantity: 1 }), 'added');
  clearOrderedCart([item]);
  assert.deepEqual(JSON.parse(storage.getItem('poetio-cart')), [{ ...item, quantity: 10 }]);
});

test('blocked reads, malformed data and ignored writes never confirm an addition', t => {
  const storage = browser(t);
  const item = { book_id: crypto.randomUUID(), cover: 1, quantity: 1 };
  let notifications = 0;
  window.addEventListener('poetio-cart-change', () => notifications++);
  storage.setItem('poetio-cart', '[');
  assert.equal(addToCart(item), 'storage');
  assert.equal(storage.getItem('poetio-cart'), '[');
  storage.setItem('poetio-cart', '[]');
  storage.setItem = () => {};
  assert.equal(addToCart(item), 'storage');
  storage.getItem = () => {
    throw new Error('blocked');
  };
  assert.equal(addToCart(item), 'storage');
  assert.equal(notifications, 0);
});
