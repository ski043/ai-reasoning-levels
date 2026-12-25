import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  // this folder is the project, whatever lockfiles lie above it in the hotel
  turbopack: { root: __dirname },
  // The hotel may show the page in an iframe. A sandboxed one without
  // allow-same-origin has the origin "null", and then needs permission to read
  // our own baked room. (The same for the API is granted in proxy.ts.)
  async headers() {
    return [{ source: "/bake/:path*", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] }];
  },
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
  },
};

export default nextConfig;
