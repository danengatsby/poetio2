export { MAX_IMPORTED_FAVORITES } from '@/lib/favorites';
export const guestFavoritesKey = 'poetio:favorites:v1';

// Only the registration request is capped. Keep the entire browser list.
export function readGuestFavorites(raw?: string | null): string[] {
  try {
    const snapshot = raw === undefined ? localStorage.getItem(guestFavoritesKey) : raw;
    const value: unknown = JSON.parse(snapshot ?? '[]');
    return Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 64))]
      : [];
  } catch {
    return [];
  }
}

export function removeGuestFavorites(ids: string[]) {
  try {
    // Another tab may have saved more poems while registration was in progress.
    const current: unknown = JSON.parse(localStorage.getItem(guestFavoritesKey) ?? '[]');
    if (!Array.isArray(current)) return;
    const confirmed = new Set(ids);
    const remaining = current.filter(id => !confirmed.has(id));
    if (remaining.length === current.length) return;
    localStorage.setItem(guestFavoritesKey, JSON.stringify(remaining));
    window.dispatchEvent(new Event(guestFavoritesKey));
  } catch {
    /* A blocked browser store cannot be cleared from the account flow. */
  }
}
