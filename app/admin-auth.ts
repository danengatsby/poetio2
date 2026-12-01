import { headers } from 'next/headers';
import { OWNER_HEADER } from '@/lib/access';

/**
 * The administrator's address for this page request, or null. nginx adds it only after
 * the administration password is accepted, and empties it on every other request
 * (deploy/poetio-proxy.conf); compare it with isOwnerEmail before showing anything private.
 */
export async function getAdminEmail(): Promise<string | null> {
  return (await headers()).get(OWNER_HEADER)?.trim() || null;
}
