import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // The hotel may embed the room in a sandboxed iframe or call the API from its own page.
  headers: async () =>
    ["/room/:path*", "/api/:path*"].map((source) => ({
      source,
      headers: [
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Access-Control-Allow-Methods", value: "GET, POST, PATCH, DELETE, OPTIONS" },
        { key: "Access-Control-Allow-Headers", value: "Content-Type" },
      ],
    })),
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
