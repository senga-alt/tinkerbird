import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Pages of the past that came with this deployment are plain files, and files are served first. Newer ones are written on demand.
  rewrites: async () => ({ beforeFiles: [], afterFiles: [{ source: "/past/:page(\\d+).json", destination: "/api/past/:page" }], fallback: [] }),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
