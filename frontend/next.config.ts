import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // Paths used before the redesign.
  redirects: async () => [
    { source: "/dashboard", destination: "/overview", permanent: false },
    { source: "/targets", destination: "/applications", permanent: false },
    { source: "/campaigns/:path*", destination: "/scans/:path*", permanent: false },
  ],
};

export default nextConfig;
