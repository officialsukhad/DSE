import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { securityHeaders } from "./security-headers.ts";

const nextConfig: NextConfig = {
  // CLAUDE.md is the only instruction file, so stop `next dev` from writing its own.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  // Search engines stay away from everything, unless `src/proxy.ts` says otherwise for a page.
  headers: () => Promise.resolve([{ source: "/:path*", headers: Object.entries({ ...securityHeaders, "X-Robots-Tag": "noindex, nofollow" }).map(([key, value]) => ({ key, value })) }]),
};

export default createNextIntlPlugin("./src/i18n/request.ts")(nextConfig);
