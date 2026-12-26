import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets the 3D files load even when the hotel sandboxes the iframe.
  headers: async () => [
    { source: "/room/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
  ],
  agentRules: false,
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
