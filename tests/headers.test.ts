import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import {
  HSTS_MAX_AGE,
  SECURITY_HEADER_ENTRIES,
  applySecurityHeaders,
} from "@/lib/security-headers";
import nextConfig from "../next.config";

const BASE = "http://localhost:3000";

const REQUIRED = {
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": `max-age=${HSTS_MAX_AGE}; includeSubDomains; preload`,
} as const;

function expectSecurityHeaders(headers: Headers) {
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
}

describe("security header values", () => {
  it("lists every required header, without unsafe-eval", () => {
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

  it("is what next.config sends on / and on every other path", async () => {
    const fn = nextConfig.headers;
    expect(fn).toBeTypeOf("function");
    const rules = await fn!();
    expect(rules.map((r) => r.source).sort()).toEqual(["/", "/:path*"].sort());
    for (const rule of rules) {
      const headers = new Headers(rule.headers.map((h) => [h.key, h.value] as [string, string]));
      expectSecurityHeaders(headers);
    }
  });
});

describe("middleware attaches the headers to every response", () => {
  it.each([
    "/login",
    "/api/mcp",
    "/.well-known/oauth-authorization-server",
    "/oauth/authorize",
    "/oauth/token",
  ])("%s", async (path) => {
    const res = await middleware(new NextRequest(`${BASE}${path}`));
    expectSecurityHeaders(res.headers);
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
