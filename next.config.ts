import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  allowedDevOrigins: ["oc-dev.pryce.fyi", "*.pryce.fyi", "dendrite", "dendrite.local"],
};

export default nextConfig;
