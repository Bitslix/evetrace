import type { EveEvent } from "@evetrace/shared";

/**
 * In-game events from EVE Online's own news feed. There is no event API; the JSON feed of
 * eveonline.com tags event articles `in-game-events`, and each article carries its header image
 * as og:image. The dates come from the text ("Combat sites await until 7 January").
 */

export const NEWS_FEED_URL = "https://www.eveonline.com/rss/json";
const IMAGE_HOST = "images.ctfassets.net";
/** An event article without an end date counts as running this long after it went out. */
const DEFAULT_RUN_S = 14 * 86400;

export interface FeedItem {
  title: string;
  link: string;
  description?: string;
  tags?: string[];
  /** "2026-12-08T00:00:00" (UTC). */
  publishingDate: string;
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const DAY_MONTH = String.raw`(\d{1,2})(?:st|nd|rd|th)?\s+(${MONTHS.join("|")})`;

/** "7 January" after `from` (unix s): the next such date, as unix seconds at 00:00 UTC. */
function nextDate(day: number, month: number, from: number): number {
  const year = new Date(from * 1000).getUTCFullYear();
  let t = Date.UTC(year, month, day) / 1000;
  // An event running over new year: "until 7 January" written in December.
  if (t < from - 31 * 86400) t = Date.UTC(year + 1, month, day) / 1000;
  return t;
}

const toUnix = (iso: string) => Math.floor(Date.parse(iso.endsWith("Z") ? iso : `${iso}Z`) / 1000);
const plain = (html = "") =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#160;|&nbsp;/g, " ")
    .replace(/\s+/g, " ");

/** When the event starts and ends, from its article; null when it is no event article. */
export function eventWindow(item: FeedItem): { startsAt: number; endsAt: number } | null {
  if (!item.tags?.includes("in-game-events")) return null;
  const published = toUnix(item.publishingDate);
  if (!Number.isFinite(published)) return null;
  // "Winter Nexus Returns on 8 December": an announcement, the event starts later.
  const start = new RegExp(String.raw`\bon\s+${DAY_MONTH}`, "i").exec(item.title);
  const startsAt = start
    ? Math.max(
        published,
        nextDate(Number(start[1]), MONTHS.indexOf((start[2] ?? "").toLowerCase()), published),
      )
    : published;
  // "... until 7 January", "until 23:59 UTC on 9 December": the end of that day.
  const end = new RegExp(String.raw`\buntil\s+(?:\d{1,2}:\d{2}\s+UTC\s+on\s+)?${DAY_MONTH}`, "i").exec(
    plain(item.description),
  );
  const endsAt = end
    ? nextDate(Number(end[1]), MONTHS.indexOf((end[2] ?? "").toLowerCase()), startsAt) + 86400 - 1
    : startsAt + DEFAULT_RUN_S;
  return { startsAt, endsAt };
}

/** The newest event article whose event runs at `now`. */
export function activeEvent(items: FeedItem[], now: number): (FeedItem & { endsAt: number }) | null {
  const sorted = [...items].sort((a, b) => toUnix(b.publishingDate) - toUnix(a.publishingDate));
  for (const item of sorted) {
    const w = eventWindow(item);
    if (w && w.startsAt <= now && now < w.endsAt) return { ...item, endsAt: w.endsAt };
  }
  return null;
}

/** The article's og:image on Fenris Creations' CDN, asked for at 1600 px wide (16:9 as published). */
export function ogImage(html: string): string | null {
  const m = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(html);
  if (!m?.[1]) return null;
  try {
    const url = new URL(m[1].replace(/&amp;/g, "&"));
    if (url.protocol !== "https:" || url.hostname !== IMAGE_HOST) return null;
    url.search = "fm=jpg&w=1600&q=80";
    return url.toString();
  } catch {
    return null;
  }
}

async function get(url: string, fetchImpl: typeof fetch): Promise<Response> {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": process.env.USER_AGENT ?? "evetrace", Accept: "*/*" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return res;
}

/** The event running now, with its header image, or null. Two requests at most. */
export async function fetchActiveEvent(
  now: number,
  fetchImpl: typeof fetch = fetch,
): Promise<EveEvent | null> {
  const feed = (await (await get(NEWS_FEED_URL, fetchImpl)).json()) as FeedItem[] | Record<string, FeedItem>;
  const items = Array.isArray(feed) ? feed : Object.values(feed);
  const event = activeEvent(items, now);
  if (!event) return null;
  const link = new URL(event.link);
  if (link.hostname !== "www.eveonline.com") return null;
  const image = ogImage(await (await get(link.toString(), fetchImpl)).text());
  return { title: event.title.trim(), link: link.toString(), image, endsAt: event.endsAt };
}
