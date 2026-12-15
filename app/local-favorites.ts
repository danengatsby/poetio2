export const guestFavoritesKey = 'poetio:favorites:v1';
import { MAX_IMPORTED_FAVORITES } from '@/lib/favorites';
export { MAX_IMPORTED_FAVORITES };

export function readGuestFavorites(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(guestFavoritesKey) || '[]');
    return Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length <= 64))].slice(
          0,
          MAX_IMPORTED_FAVORITES,
        )
      : [];
  } catch {
    return [];
  }
}

export function removeGuestFavorites(ids: string[]) {
  try {
    const remove = new Set(ids);
    localStorage.setItem(guestFavoritesKey, JSON.stringify(readGuestFavorites().filter(id => !remove.has(id))));
    window.dispatchEvent(new Event(guestFavoritesKey));
  } catch {
    /* A blocked browser store cannot be cleared from the account flow. */
  }
}
