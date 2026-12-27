import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  devIndicators: false,
  poweredByHeader: false,
  // Lets several builds live next to each other during development.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // The hotel may show the room in a sandboxed frame, which has no origin of its own, or ask for bookings from another
  // address. There are no cookies or logins to protect, so everybody may read.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Access-Control-Allow-Origin", value: "*" },
        { key: "Access-Control-Allow-Methods", value: "GET, HEAD, POST, PATCH, DELETE, OPTIONS" },
        { key: "Access-Control-Allow-Headers", value: "Content-Type" },
        { key: "Access-Control-Expose-Headers", value: "Date, Allow" },
      ],
    },
  ],
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
