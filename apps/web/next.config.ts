import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@legalmusic/design", "@legalmusic/domain"],
};

export default nextConfig;
