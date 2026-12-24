import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // the room may sit inside a bigger folder with its own lockfile
  turbopack: { root: __dirname },
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
