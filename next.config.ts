import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // POST /api/grade reads the sealed golden set at runtime; make sure Vercel's
  // serverless bundle includes it (the fixture files are only read by scripts).
  outputFileTracingIncludes: {
    "/api/grade": ["./data/golden/golden-set.json"],
  },
};

export default nextConfig;
