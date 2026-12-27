import type { NextConfig } from "next";

// The hotel may show the room in a sandboxed iframe (no "allow-same-origin"). The page
// then has no origin of its own, the browser sends "Origin: null", and even its requests
// back to this app are cross-origin.
const anyoneMayRead = [{ key: "Access-Control-Allow-Origin", value: "*" }];

const sandboxedPageMayUseTheApi = [
  { key: "Access-Control-Allow-Origin", value: "null" },
  { key: "Access-Control-Allow-Methods", value: "GET, HEAD, POST, PATCH, DELETE, OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Content-Type" },
  // the ledger reads Date to correct a guest's badly set clock
  { key: "Access-Control-Expose-Headers", value: "Date" },
  { key: "Access-Control-Max-Age", value: "600" },
];

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
  async headers() {
    return [
      { source: "/models/:path*", headers: anyoneMayRead },
      { source: "/lightmaps/:path*", headers: anyoneMayRead },
      // Ordinary other websites (which send their own origin) get no CORS headers.
      { source: "/api/:path*", has: [{ type: "header", key: "origin", value: "null" }], headers: sandboxedPageMayUseTheApi },
    ];
  },
};

export default nextConfig;
