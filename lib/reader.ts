export const registrationFee = '50 RON';
export type AccountRole = 'free' | 'paid' | 'admin';
export type ReaderRole = Exclude<AccountRole, 'admin'>;
export const roleLabel = { free: 'Free', paid: 'Paid', admin: 'Admin' } as const;
export type Reader = { email: string; favorites: string[]; role: ReaderRole; reference: string };
export type AccountAction =
  'register' | 'login' | 'recover' | 'change' | 'changeemail' | 'delete' | 'logout' | 'favorite';
// Apply only when setting a password. Existing passwords must still work at sign-in.
export function validPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256) return false;
  const password = value.normalize('NFC');
  return /^[\p{L}\p{Nd}]{6,12}$/u.test(password) && /\p{L}/u.test(password) && /\p{Nd}/u.test(password);
}
export const emailLimit = 254;
export function readerEmail(input: unknown) {
  if (typeof input !== 'string') return '';
  const value = input.trim();
  if (value.length > emailLimit) return '';
  const [local, domain, ...extra] = value.split('@');
  if (!local || !domain || extra.length || local.length > 64 || !domain.includes('.')) return '';
  if (
    !/^[a-zA-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/.test(local) ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..')
  )
    return '';
  const label = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
  return domain.split('.').every(part => label.test(part)) ? value : '';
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
