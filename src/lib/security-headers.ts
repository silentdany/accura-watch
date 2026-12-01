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
 * - `form-action 'self'` is the default. It is omitted only on the OAuth
 *   consent page (`/oauth/authorize`) and the decision POST (`/oauth/decision`).
 *   After the user submits that form, Chrome applies `form-action` to the 303
 *   toward the client's `redirect_uri`. Those URIs can be loopback http or app
 *   schemes, so there is no usable allowlist. Everywhere else keeps `form-action
 *   'self'`.
 * - HSTS uses the same value Vercel already sends
 *   (`max-age=63072000; includeSubDomains; preload`). Browsers ignore it on
 *   HTTP, so it is safe to set on every response.
 */

export const HSTS_MAX_AGE = 63072000;

export type SecurityHeaderOptions = {
  /** When false, the CSP has no `form-action` directive. Default true. */
  formActionSelf?: boolean;
};

const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://www.google.com",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
] as const;

export function contentSecurityPolicy(opts: SecurityHeaderOptions = {}): string {
  const directives: string[] = [...CSP_DIRECTIVES];
  if (opts.formActionSelf !== false) directives.push("form-action 'self'");
  directives.push("object-src 'none'", "upgrade-insecure-requests");
  return directives.join("; ");
}

export function securityHeaders(opts: SecurityHeaderOptions = {}): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(opts),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": `max-age=${HSTS_MAX_AGE}; includeSubDomains; preload`,
  };
}

/** Paths whose response may redirect a consent form to an external `redirect_uri`. */
export function isConsentPath(pathname: string): boolean {
  return (
    pathname === "/oauth/authorize" ||
    pathname.startsWith("/oauth/authorize/") ||
    pathname === "/oauth/decision" ||
    pathname.startsWith("/oauth/decision/")
  );
}

export const SECURITY_HEADERS = securityHeaders();
export const CONSENT_SECURITY_HEADERS = securityHeaders({ formActionSelf: false });

export const SECURITY_HEADER_ENTRIES = Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value }));
export const CONSENT_SECURITY_HEADER_ENTRIES = Object.entries(CONSENT_SECURITY_HEADERS).map(([key, value]) => ({
  key,
  value,
}));

/** Copy the security headers onto a response (middleware). Existing keys are overwritten with these values. */
export function applySecurityHeaders(headers: Headers, opts: SecurityHeaderOptions = {}): void {
  for (const [key, value] of Object.entries(securityHeaders(opts))) {
    headers.set(key, value);
  }
}
