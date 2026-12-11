import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Each track runs its dev server with its own dist dir (NEXT_DIST_DIR=.next-tN).
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
