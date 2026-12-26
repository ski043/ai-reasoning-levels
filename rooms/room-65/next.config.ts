import type { NextConfig } from "next";

// A sandboxed iframe has an opaque origin, so even the room's own files and
// booking API count as cross-origin there. The API is public anyway.
const open = [
  { key: "Access-Control-Allow-Origin", value: "*" },
  { key: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, DELETE, OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Content-Type" },
];

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
  headers: async () => [
    { source: "/room/:path*", headers: open },
    { source: "/api/:path*", headers: open },
  ],
};

export default nextConfig;
