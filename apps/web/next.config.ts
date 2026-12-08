import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The canonical public address; evetrace.space and the www hosts are permanent aliases of it. */
const CANONICAL = "https://evetrace.app";
const ALIAS_HOSTS = String.raw`(?:www\.)?evetrace\.space|www\.evetrace\.app`;

const nextConfig: NextConfig = {
  // Docker image: self-contained server incl. traced workspace packages and better-sqlite3.
  ...(process.env.NEXT_STANDALONE ? { output: "standalone", outputFileTracingRoot: repoRoot } : {}),
  // Social cards read the Jost TTFs from disk (src/lib/og.tsx); the standalone server must ship them.
  outputFileTracingIncludes: { "/**": ["./src/assets/fonts/*.ttf"] },
  cacheComponents: true,
  partialPrefetching: true,
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@evetrace/db", "@evetrace/shared", "@evetrace/analysis"],
  // URLs of the original EVE Who site. Name URLs (/character/{name}, /pilot/{name}) are resolved in src/proxy.ts.
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: ALIAS_HOSTS }],
        destination: `${CANONICAL}/:path*`,
        permanent: true,
      },
      { source: "/list/corp/char/:list/:id/:page", destination: "/corporation/:id", permanent: false },
      { source: "/list/alli/corp/:list/:id/:page", destination: "/alliance/:id", permanent: false },
    ];
  },
  images: {
    remotePatterns: [{ protocol: "https", hostname: "images.evetech.net" }],
  },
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
