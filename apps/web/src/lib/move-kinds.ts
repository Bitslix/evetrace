/** The four movement lists behind the home board's "Who moved" tiles (no server code: the proxy reads it). */
export const MOVE_KINDS = ["corporations", "alliances", "biomassed", "new-corporations"] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

export const MOVE_WINDOWS = [1, 7, 30] as const;
export type MoveWindow = (typeof MOVE_WINDOWS)[number];

export const isMoveKind = (v: string): v is MoveKind => (MOVE_KINDS as readonly string[]).includes(v);

/** A biomassed character at least this old is worth a second look: nobody deletes one on a whim. */
export const VETERAN_YEARS = 15;
export const VETERAN_SECONDS = VETERAN_YEARS * 365.25 * 86_400;

/** A character younger than this gets the "Young character" badge, and "Hide new characters" drops it. */
export const YOUNG_DAYS = 90;
export const YOUNG_SECONDS = YOUNG_DAYS * 86_400;

/** Heading and lede per list: the page, its metadata and its social card use the same words. */
export const MOVE_COPY: Record<MoveKind, { title: string; lede: string }> = {
  corporations: {
    title: "Who changed corporation",
    lede: "Every corporation join we have seen, with the corporation each pilot came from.",
  },
  alliances: { title: "Who changed alliance", lede: "Corporations joining, leaving or swapping alliances." },
  biomassed: {
    title: "Who was biomassed",
    lede: "Characters that went to Doomheim, with the corporation they left behind.",
  },
  "new-corporations": {
    title: "Who founded a corporation",
    lede: "Player corporations founded in the window, with their CEO and alliance.",
  },
};
