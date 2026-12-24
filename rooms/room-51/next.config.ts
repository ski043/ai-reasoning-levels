import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  poweredByHeader: false,
  // The room may be shown in a sandboxed iframe, which counts as a foreign origin for its own models, pictures and fonts.
  headers: async () => ["/assets/:path*", "/_next/static/:path*"].map((source) => ({ source, headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] })),
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
