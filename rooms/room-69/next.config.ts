import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
  poweredByHeader: false,
  devIndicators: false,
  // Nothing here needs a login, so other pages of the hotel may use it directly. In a sandboxed frame the room itself
  // counts as such a page.
  headers: async () => [
    { source: "/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
    {
      source: "/api/:path*",
      headers: [
        { key: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, DELETE, OPTIONS" },
        { key: "Access-Control-Allow-Headers", value: "Content-Type" },
      ],
    },
  ],
};

export default nextConfig;
