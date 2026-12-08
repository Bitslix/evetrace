import { SITE_DESCRIPTION } from "./seo";

/** Title and one-line pitch of the fixed pages: shared by their metadata and their social cards. */
export const PAGE_COPY = {
  corp: {
    path: "/corp",
    eyebrow: "Rankings",
    title: "Corporations",
    text: "The biggest, growing, shrinking, pirate and carebear corporations of New Eden, refreshed every two hours.",
  },
  alli: {
    path: "/alli",
    eyebrow: "Rankings",
    title: "Alliances",
    text: "The biggest, growing and shrinking alliances of New Eden by members and corporations.",
  },
  stats: {
    path: "/stats",
    eyebrow: "New Eden in numbers",
    title: "Statistics",
    text: "Characters, corporations, alliances and killmails EVETrace knows about, refreshed every four hours.",
  },
  compare: {
    path: "/compare",
    eyebrow: "Alt check",
    title: "Compare characters",
    text: "Up to four characters side by side: alt signals, corp histories on one time axis and active hours.",
  },
  about: {
    path: "/about",
    eyebrow: "About",
    title: "About EVETrace",
    text: "Why EVETrace exists: a modern take on EVE Who, with more detail on every capsuleer, corporation and alliance.",
  },
} as const;

export type PageKey = keyof typeof PAGE_COPY;
export { SITE_DESCRIPTION };
