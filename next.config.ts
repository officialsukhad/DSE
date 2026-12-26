import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // CLAUDE.md is the only instruction file, so stop `next dev` from writing its own.
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
};

export default nextConfig;
