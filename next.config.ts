import type { NextConfig } from "next";
import { SECURITY_HEADER_ENTRIES } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  // Vercel-ready defaults; keep empty for App Router SSR.
  poweredByHeader: false,
  async headers() {
    return [
      { source: "/", headers: SECURITY_HEADER_ENTRIES },
      { source: "/:path*", headers: SECURITY_HEADER_ENTRIES },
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
