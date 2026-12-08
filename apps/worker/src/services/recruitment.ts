import { fetchRetry } from "./zkill";

const FORUM = "https://forums.eveonline.com";

/**
 * The forum's recruitment boards: the English Recruitment Center and the language sections.
 * Discourse resolves a bare id (/c/63.json) to the category, whatever its slug.
 */
export const RECRUITMENT_CATEGORIES = [
  { id: 63, label: "Recruitment Center" },
  { id: 30, label: "Rekrutierung" },
  { id: 37, label: "Recrutement" },
  { id: 126, label: "Centro de Reclutamiento" },
  { id: 106, label: "Recruitment (JP)" },
  { id: 113, label: "Recruitment (KR)" },
] as const;

export interface ForumAd {
  topicId: number;
  categoryId: number;
  slug: string;
  title: string;
  authorName: string;
  seeking: boolean;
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
 * A pilot looking for a home rather than a corporation looking for pilots:
 * "USTZ PvP pilot looking for a corp", "LF corp", "Returning player seeking a new home".
 * "Looking for pilots" is an advert and stays one.
 */
export function isSeeking(title: string): boolean {
  const t = title.toLowerCase();
  if (/\b(?:lf|lfc|lfg)\s*(?:corp|a corp|corporation)\b/.test(t)) return true;
  return /\b(?:looking|searching|seeking)\s+(?:for\s+)?(?:a\s+|an\s+|my\s+)?(?:new\s+|good\s+|active\s+|chill\s+|small\s+|[\w-]+\s+){0,2}(?:home|corp\w*|group|crew|family|alliance)\b/.test(
    t,
  );
}

/** Forum accounts are characters; the display name is the character name (username has _ for spaces). */
export function parseForumPage(body: DiscourseList, categoryId: number): { ads: ForumAd[]; more: boolean } {
  const users = new Map(
    (body.users ?? []).map((u) => [u.id, u.name?.trim() || u.username.replace(/_/g, " ")]),
  );
  const ads: ForumAd[] = [];
  for (const t of body.topic_list.topics) {
    if (t.pinned) continue;
    const op = t.posters.find((p) => p.description?.includes("Original Poster")) ?? t.posters[0];
    const authorName = op ? users.get(op.user_id) : undefined;
    const createdAt = sec(t.created_at);
    if (!authorName || createdAt === null) continue;
    ads.push({
      topicId: t.id,
      categoryId,
      slug: t.slug,
      title: t.title,
      authorName,
      seeking: isSeeking(t.title),
      closed: t.closed,
      postsCount: t.posts_count,
      createdAt,
      lastPostedAt: sec(t.last_posted_at),
    });
  }
  return { ads, more: Boolean(body.topic_list.more_topics_url) };
}

/** One page of a recruitment board, newest activity first (page 0 is the first). Paced by host-gate. */
export async function fetchRecruitmentPage(
  categoryId: number,
  page: number,
): Promise<{ ads: ForumAd[]; more: boolean }> {
  const res = await fetchRetry(`${FORUM}/c/${categoryId}.json?page=${page}`, 20_000);
  if (!res.ok) throw new Error(`Recruitment board ${categoryId} page ${page}: HTTP ${res.status}`);
  return parseForumPage((await res.json()) as DiscourseList, categoryId);
}

export const forumTopicUrl = (slug: string, id: number) => `${FORUM}/t/${slug}/${id}`;
