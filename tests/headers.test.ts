import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import {
  CONSENT_SECURITY_HEADER_ENTRIES,
  HSTS_MAX_AGE,
  SECURITY_HEADER_ENTRIES,
  applySecurityHeaders,
  contentSecurityPolicy,
  isConsentPath,
} from "@/lib/security-headers";
import nextConfig from "../next.config";

const BASE = "http://localhost:3000";

const REQUIRED = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": `max-age=${HSTS_MAX_AGE}; includeSubDomains; preload`,
} as const;

function expectSecurityHeaders(headers: Headers, opts: { formActionSelf?: boolean } = {}) {
  for (const [key, value] of Object.entries(REQUIRED)) {
    expect(headers.get(key)).toBe(value);
  }
  const csp = headers.get("Content-Security-Policy");
  expect(csp).toBeTruthy();
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
  expect(csp).toContain("font-src 'self'");
  expect(csp).toContain("connect-src 'self'");
  expect(csp).toContain("https://www.google.com");
  expect(csp).not.toMatch(/unsafe-eval/);
  if (opts.formActionSelf === false) {
    expect(csp).not.toMatch(/form-action/);
  } else {
    expect(csp).toContain("form-action 'self'");
  }
}

const CONSENT_SOURCES = ["/oauth/authorize", "/oauth/authorize/:path*", "/oauth/decision", "/oauth/decision/:path*"];
const DEFAULT_SOURCES = ["/", "/((?!oauth/authorize|oauth/decision).*)"];

describe("security header values", () => {
  it("lists every required header, without unsafe-eval, and form-action 'self' by default", () => {
    const headers = new Headers();
    applySecurityHeaders(headers);
    expectSecurityHeaders(headers);
    expect(SECURITY_HEADER_ENTRIES.map((h) => h.key).sort()).toEqual(
      [
        "Content-Security-Policy",
        "Referrer-Policy",
        "Strict-Transport-Security",
        "X-Content-Type-Options",
        "X-Frame-Options",
      ].sort(),
    );
  });

  it("omits form-action on the consent CSP only", () => {
    expect(contentSecurityPolicy()).toContain("form-action 'self'");
    expect(contentSecurityPolicy({ formActionSelf: false })).not.toMatch(/form-action/);
    expect(isConsentPath("/oauth/authorize")).toBe(true);
    expect(isConsentPath("/oauth/decision")).toBe(true);
    expect(isConsentPath("/oauth/token")).toBe(false);
    expect(isConsentPath("/login")).toBe(false);
  });

  it("is what next.config sends, with no overlapping CSP on the consent paths", async () => {
    const fn = nextConfig.headers;
    expect(fn).toBeTypeOf("function");
    const rules = await fn!();
    expect(rules.map((r) => r.source).sort()).toEqual([...CONSENT_SOURCES, ...DEFAULT_SOURCES].sort());
    for (const rule of rules) {
      const headers = new Headers(rule.headers.map((h) => [h.key, h.value] as [string, string]));
      const consent = CONSENT_SOURCES.includes(rule.source);
      expectSecurityHeaders(headers, { formActionSelf: !consent });
    }
    expect(CONSENT_SECURITY_HEADER_ENTRIES.find((h) => h.key === "Content-Security-Policy")?.value).not.toMatch(
      /form-action/,
    );
  });
});

describe("middleware attaches the headers to every response", () => {
  it.each(["/login", "/api/mcp", "/.well-known/oauth-authorization-server", "/oauth/token"])("%s", async (path) => {
    const res = await middleware(new NextRequest(`${BASE}${path}`));
    expectSecurityHeaders(res.headers);
  });

  it.each(["/oauth/authorize", "/oauth/decision"])("%s omits form-action so the client redirect is not blocked", async (path) => {
    const res = await middleware(new NextRequest(`${BASE}${path}`));
    expectSecurityHeaders(res.headers, { formActionSelf: false });
  });

  it("keeps the ?key= deprecation headers and still sends the security headers", async () => {
    const res = await middleware(new NextRequest(`${BASE}/api/mcp?key=aw_test`));
    expect(res.headers.get("deprecation")).toBe("@1795305600");
    expect(res.headers.get("link")).toContain('rel="deprecation"');
    expectSecurityHeaders(res.headers);
  });

  it("sends them on the redirect to /login as well", async () => {
    const res = await middleware(new NextRequest(`${BASE}/`));
    expect(res.status).toBeGreaterThanOrEqual(300);
    expect(res.status).toBeLessThan(400);
    expect(res.headers.get("location")).toContain("/login");
    expectSecurityHeaders(res.headers);
  });
});
