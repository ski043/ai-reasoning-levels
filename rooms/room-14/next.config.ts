import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // This folder is the whole project, whatever lockfiles sit above it.
  turbopack: { root: __dirname },
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
