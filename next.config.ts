import type { NextConfig } from "next";
import { CONSENT_SECURITY_HEADER_ENTRIES, SECURITY_HEADER_ENTRIES } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Vercel-ready defaults; keep empty for App Router SSR.
  poweredByHeader: false,
  async headers() {
    // Consent sources are listed first and excluded from the catch-all, so the
    // two CSPs are never both applied to the same path (browsers enforce every
    // Content-Security-Policy header they receive).
    return [
      { source: "/oauth/authorize", headers: CONSENT_SECURITY_HEADER_ENTRIES },
      { source: "/oauth/authorize/:path*", headers: CONSENT_SECURITY_HEADER_ENTRIES },
      { source: "/oauth/decision", headers: CONSENT_SECURITY_HEADER_ENTRIES },
      { source: "/oauth/decision/:path*", headers: CONSENT_SECURITY_HEADER_ENTRIES },
      { source: "/", headers: SECURITY_HEADER_ENTRIES },
      { source: "/((?!oauth/authorize|oauth/decision).*)", headers: SECURITY_HEADER_ENTRIES },
    ];
  },
  async rewrites() {
    return [
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/metadata/authorization-server" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/oauth/metadata/authorization-server" },
      { source: "/.well-known/openid-configuration", destination: "/api/oauth/metadata/authorization-server" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/metadata/protected-resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/oauth/metadata/protected-resource" },
    ];
  },
};

export default nextConfig;
