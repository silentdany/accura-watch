/**
 * Browser security headers applied to every response.
 *
 * Set in two places so nothing is missed:
 * - `src/middleware.ts`, including redirects to /login (next.config headers
 *   are not applied to middleware redirects)
 * - `next.config.ts` `headers()`, for static assets the middleware matcher skips
 *   (`/_next/static`, images)
 *
 * Content-Security-Policy notes (Next.js 15 App Router):
 * - `script-src` allows `'unsafe-inline'` and not `'unsafe-eval'`. The framework
 *   emits inline scripts for the RSC payload and hydration. A per-request nonce
 *   would have to be generated in middleware and threaded into the root layout
 *   and every new page; missing one route (the OAuth consent screen, a future
 *   page) would break the UI, so a nonce is not used here.
 * - `style-src` allows `'unsafe-inline'` for next/font CSS variables and the
 *   few inline style props in the UI (favicon size, chart colors).
 * - Fonts: `next/font` self-hosts Geist, so `font-src` is `'self'` only.
 * - Images: site favicons are loaded from Google's S2 service
 *   (`https://www.google.com/s2/favicons`, see `faviconUrl`).
 * - `connect-src 'self'`: Better Auth and the APIs are same-origin.
 * - HSTS uses the same value Vercel already sends
 *   (`max-age=63072000; includeSubDomains; preload`). Browsers ignore it on
 *   HTTP, so it is safe to set on every response.
 */

export const HSTS_MAX_AGE = 63072000;

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://www.google.com",
    "font-src 'self'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; "),
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": `max-age=${HSTS_MAX_AGE}; includeSubDomains; preload`,
};

export const SECURITY_HEADER_ENTRIES = Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value }));

/** Copy the security headers onto a response (middleware). Existing keys are overwritten with these values. */
export function applySecurityHeaders(headers: Headers): void {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
}
