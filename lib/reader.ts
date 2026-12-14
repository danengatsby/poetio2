export type Reader = { username: string; favorites: string[] };
export type AccountAction = 'register' | 'login' | 'recover' | 'change' | 'delete' | 'logout' | 'favorite';
export const minimumLength = 15;
export function validPassword(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 256 || /[\r\n\0]/.test(value)) return false;
  const length = Array.from(value.normalize('NFC')).length;
  return length >= minimumLength && length <= 128 && !!value.trim() && !/^(.)\1+$/u.test(value);
}
export function readerName(name: unknown) {
  const value = typeof name === 'string' ? name.trim().normalize('NFKC') : '';
  return /^[\p{L}\p{Nd}][\p{L}\p{Nd}._-]{2,31}$/u.test(value) ? value : '';
}
