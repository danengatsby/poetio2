import { getPoemDb } from '@/db/binding';
import { clientIp } from '@/db/client-ip';
import { getGeoLocator } from '@/db/geo-binding';
import { recordReading, recordVisit } from '@/db/visits';
import { apiError, AppError, isOwnerRequest, readJson, requireSameOrigin } from '@/lib/access';
import type { PlaceFields } from '@/lib/visits';

export const dynamic = 'force-dynamic';

// The place comes from the server's own IP location database (deploy/poetio-geoip.service).
function place(ip: string): PlaceFields | null {
  return (ip && getGeoLocator()?.lookup(ip)) || null;
}

// One page view of the public site, reported by the page itself (app/visit-tracker.tsx).
export async function POST(request: Request) {
  try {
    requireSameOrigin(request);
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      throw new AppError(415, 'Formatul cererii nu este acceptat.');
    const body = ((await readJson(request, 2_048)) ?? {}) as Record<string, unknown>;
    // The owner's own reading, signed in to the administration, is not counted.
    if (!isOwnerRequest(request)) {
      const ip = clientIp(request);
      if ('kind' in Object(body)) await recordReading(getPoemDb(), body, ip, request.headers.get('user-agent') ?? '');
      else
        await recordVisit(getPoemDb(), {
          path: body.path,
          referrer: body.referrer,
          language: body.language,
          ip,
          userAgent: request.headers.get('user-agent') ?? '',
          siteHost: new URL(request.url).host,
          place: place(ip),
        });
    }
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return apiError(error);
  }
}
