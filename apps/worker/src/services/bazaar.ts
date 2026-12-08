import { fetchRetry } from "./zkill";

const FORUM = "https://forums.eveonline.com";
const CATEGORY = "/c/marketplace/character-bazaar/60";

export type ListingKind = "wts" | "wtb" | "other";

export interface BazaarTopic {
  topicId: number;
  slug: string;
  title: string;
  authorName: string;
  kind: ListingKind;
  sold: boolean;
  closed: boolean;
  postsCount: number;
  createdAt: number;
  lastPostedAt: number | null;
}

interface DiscourseTopic {
  id: number;
  slug: string;
  title: string;
  posts_count: number;
  created_at: string;
  last_posted_at: string | null;
  pinned: boolean;
  closed: boolean;
  posters: { user_id: number; description?: string }[];
}

interface DiscourseList {
  users?: { id: number; username: string; name?: string | null }[];
  topic_list: { topics: DiscourseTopic[]; more_topics_url?: string };
}

const sec = (iso: string | null) => (iso ? Math.floor(new Date(iso).getTime() / 1000) : null);

/**
 * Sale or wanted thread? Bazaar titles are free text; most sale threads say WTS, many only list the
 * skill points and a price. Buyers mark theirs WTB, and their author is the buyer, not a character for sale.
 */
export function classifyTitle(title: string, author: string): { kind: ListingKind; sold: boolean } {
  const t = title.toLowerCase();
  const sold = /\bsold\b/.test(t) && !/\b(un|not )sold\b/.test(t);
  if (/^(isd|ccp)[ _]/i.test(author)) return { kind: "other", sold: false };
  if (/\b(wtb|buying|want(ing)? to buy|looking (to buy|for))\b/.test(t)) return { kind: "wtb", sold: false };
  if (/\b(price ?check|pc)\b/.test(t) && !/\bwts\b/.test(t)) return { kind: "other", sold };
  return { kind: "wts", sold };
}

/** Forum accounts are characters; the display name is the character name (username has _ for spaces). */
export function parseBazaarPage(body: DiscourseList): { topics: BazaarTopic[]; more: boolean } {
  const users = new Map(
    (body.users ?? []).map((u) => [u.id, u.name?.trim() || u.username.replace(/_/g, " ")]),
  );
  const topics: BazaarTopic[] = [];
  for (const t of body.topic_list.topics) {
    if (t.pinned) continue;
    const op = t.posters.find((p) => p.description?.includes("Original Poster")) ?? t.posters[0];
    const authorName = op ? users.get(op.user_id) : undefined;
    const createdAt = sec(t.created_at);
    if (!authorName || createdAt === null) continue;
    topics.push({
      topicId: t.id,
      slug: t.slug,
      title: t.title,
      authorName,
      ...classifyTitle(t.title, authorName),
      closed: t.closed,
      postsCount: t.posts_count,
      createdAt,
      lastPostedAt: sec(t.last_posted_at),
    });
  }
  return { topics, more: Boolean(body.topic_list.more_topics_url) };
}

/** One page of the category, newest activity first (page 0 is the first). */
export async function fetchBazaarPage(page: number): Promise<{ topics: BazaarTopic[]; more: boolean }> {
  const res = await fetchRetry(`${FORUM}${CATEGORY}.json?page=${page}`, 20_000);
  if (!res.ok) throw new Error(`Character Bazaar page ${page}: HTTP ${res.status}`);
  return parseBazaarPage((await res.json()) as DiscourseList);
}

export const topicUrl = (slug: string, id: number) => `${FORUM}/t/${slug}/${id}`;
