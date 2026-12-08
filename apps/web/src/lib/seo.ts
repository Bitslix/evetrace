import type { Metadata } from "next";

export const SITE_NAME = "EVETrace";
export const SITE_DESCRIPTION =
  "Background checks on EVE Online characters, corporations and alliances for recruiters and intel: corp histories, timelines, killmail activity and possible alts.";

/** Social previews cut descriptions around 160 characters; end on a word, not mid-word. */
export function clip(text: string, max = 160): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,;:·–-]+$/, "")}…`;
}

/**
 * Title, description, canonical URL and the matching Open Graph / X fields for one page.
 * og:title and twitter:title are left out on purpose: Next fills them from the page title,
 * template included ("Name · EVETrace"). Images come from the opengraph-image files.
 */
export function pageMetadata({
  title,
  description,
  path,
  type = "website",
  noindex = false,
}: {
  title?: string;
  description: string;
  path: string;
  type?: "website" | "profile";
  noindex?: boolean;
}): Metadata {
  const desc = clip(description);
  return {
    ...(title ? { title } : {}),
    description: desc,
    alternates: { canonical: path },
    openGraph: { siteName: SITE_NAME, type, url: path, description: desc, locale: "en_US" },
    twitter: { card: "summary_large_image", description: desc },
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  };
}
