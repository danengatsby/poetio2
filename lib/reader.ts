export const registrationFee = '50 RON';
export type AccountRole = 'free' | 'paid' | 'admin';
export type ReaderRole = Exclude<AccountRole, 'admin'>;
export const roleLabel = { free: 'Free', paid: 'Paid', admin: 'Admin' } as const;
export type Reader = { username: string; favorites: string[]; role: ReaderRole; reference: string };
export type AccountAction = 'register' | 'login' | 'recover' | 'change' | 'delete' | 'logout' | 'favorite';
// Apply only when setting a password. Existing passwords must still work at sign-in.
export function validPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  const password = value.normalize('NFC');
  return /^[\p{L}\p{Nd}]{6,12}$/u.test(password) && /\p{L}/u.test(password) && /\p{Nd}/u.test(password);
}
export function readerName(name: unknown) {
  const value = typeof name === 'string' ? name.trim().normalize('NFKC') : '';
  return /^[\p{L}\p{Nd}][\p{L}\p{Nd}._-]{2,31}$/u.test(value) ? value : '';
}

// Accept compound and multilingual names, including combining marks and apostrophes.
export function personalName(input: unknown) {
  if (typeof input !== 'string' || input.length > 160) return '';
  const value = input
    .normalize('NFC')
    .trim()
    .replace(/\p{Zs}+/gu, ' ');
  return Array.from(value).length <= 80 && /^\p{L}[\p{L}\p{M}]*(?:[ ’'‐‑.-]\p{L}[\p{L}\p{M}]*)*\.?$/u.test(value)
    ? value
    : '';
}
