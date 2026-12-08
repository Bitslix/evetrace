/**
 * Public base URL: metadataBase, robots and sitemap. Read at build time for prerendered pages too,
 * so production falls back to the real domain when SITE_URL is not set.
 */
export const SITE_URL = (
  process.env.SITE_URL ??
  (process.env.NODE_ENV === "production" ? "https://evetrace.app" : "http://localhost:3000")
).replace(/\/$/, "");
