import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // 127.0.0.1 is what the Playwright e2e suite browses; without it the dev
  // server refuses its JS and the page never hydrates.
  allowedDevOrigins: ["127.0.0.1", "oc-dev.pryce.fyi", "*.pryce.fyi", "dendrite", "dendrite.local"],
};

export default nextConfig;
