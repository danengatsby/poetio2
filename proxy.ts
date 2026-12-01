import { NextResponse, type NextRequest } from 'next/server';
import { SITE_LANGUAGE_COOKIE, SITE_LANGUAGE_HEADER, siteLanguage } from './lib/site-language';
import { NONCE_HEADER, contentSecurityPolicy, createNonce } from './lib/security-headers';

export function proxy(request: NextRequest) {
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
