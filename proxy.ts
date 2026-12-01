import { NextResponse, type NextRequest } from 'next/server';
import { SITE_LANGUAGE_COOKIE, SITE_LANGUAGE_HEADER, readSiteLanguage, siteLanguage } from './lib/site-language';
import { NONCE_HEADER, contentSecurityPolicy, createNonce } from './lib/security-headers';

export function proxy(request: NextRequest) {
  // ?lang=en, ?lang=EN or ?lang=fr-FR: one permanent move to the address the site itself uses.
  // The location stays relative, so it holds the public host rather than the one behind nginx.
  const asked = request.nextUrl.searchParams.get('lang');
  const named = readSiteLanguage(asked);
  if (asked !== null && named && named !== asked && (request.method === 'GET' || request.method === 'HEAD')) {
    const search = new URLSearchParams(request.nextUrl.search);
    search.set('lang', named);
    return new NextResponse(null, {
      status: 308,
      headers: { Location: request.nextUrl.pathname + '?' + search.toString() },
    });
  }
  const language = siteLanguage(
    request.nextUrl.searchParams.get('lang'),
    request.cookies.get(SITE_LANGUAGE_COOKIE)?.value,
  );
  const headers = new Headers(request.headers);
  // Always replace the incoming values: layouts and pages share this request's
  // resolution, rather than trusting a caller-provided language header or nonce.
  headers.set(SITE_LANGUAGE_HEADER, language);
  // A new nonce for each page: vinext adds it to the page's inline data scripts, the layout
  // to the theme script, and the policy lets only those inline scripts run.
  const nonce = createNonce();
  const policy = contentSecurityPolicy(nonce);
  headers.set(NONCE_HEADER, nonce);
  headers.set('content-security-policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  // Every page, including the not-found page of an unknown address: everything except the
  // API, build files, images and the other files served as they are.
  matcher: [
    '/((?!api/|_next/|_poetio/|assets/|optimized/|subtitrari/|favicon\\.|robots\\.txt|sitemap\\.xml|feed\\.xml).*)',
  ],
};
