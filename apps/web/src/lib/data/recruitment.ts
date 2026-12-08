import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { all, kv } from "./db";

/** A thread counts as a live advert while someone posted in it within the last half year (as the worker keeps them). */
const ACTIVE_WINDOW = 182 * 86_400;
const LIMIT = 10;

export interface ForumAd {
  topicId: number;
  slug: string;
  title: string;
  authorName: string;
  authorId: number | null;
  createdAt: number;
  lastPostedAt: number | null;
  postsCount: number;
  closed: boolean;
  /** Not closed and posted in within the last half year. */
  active: boolean;
  /** "corporation": the author is in the corp or the title names it. "alliance": an alliance-wide advert. */
  scope: "corporation" | "alliance";
  /** Why the thread was matched to this corporation. */
  match: "author" | "title";
}

export interface CorpForumAds {
  ads: ForumAd[];
  /** At least one corporation-level advert is live. */
  active: boolean;
  syncedAt: number | null;
}

interface AdRow {
  topic_id: number;
  slug: string;
  title: string;
  author_name: string;
  character_id: number | null;
  corporation_id: number | null;
  alliance_id: number | null;
  created_at: number;
  last_posted_at: number | null;
  posts_count: number;
  closed: number;
}

interface Named {
  name: string | null;
  ticker: string | null;
}

const reEscape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Matches "[TICK]", "<TICK>" or "(TICK)" and the full name as whole words (names under 5 characters are too generic). */
function mentions(title: string, { name, ticker }: Named): boolean {
  const t = ticker?.trim();
  if (t && new RegExp(`[\\[<(]\\s*${reEscape(t)}\\s*[\\]>)]`, "i").test(title)) return true;
  const n = name?.trim().replace(/[.\s]+$/, "");
  if (!n || n.length < 5) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${reEscape(n)}($|[^\\p{L}\\p{N}])`, "iu").test(title);
}

/**
 * Recruitment threads on the EVE forums that belong to a corporation: the poster is in it (resolved through ESI
 * by the worker), or the title names it by ticker or name. Threads by alliance mates that name the alliance are
 * listed as alliance-wide adverts. "Looking for a corp" threads and posters in NPC corporations are left out.
 */
export async function getCorpForumAds(
  corp: { id: number } & Named,
  alliance: ({ id: number } & Named) | null,
): Promise<CorpForumAds> {
  "use cache";
  cacheTag(`corporation:${corp.id}`, "recruitment-ads");
  cacheLife("minutes");

  const now = Math.floor(Date.now() / 1000);
  const syncedAt = kv<number>("recruitment:last-sync")?.value ?? null;

  // A cheap substring pre-filter in SQL; the exact word and bracket matching runs below.
  const needles = [corp.ticker, corp.name, alliance?.ticker, alliance?.name]
    .map((s) =>
      s
        ?.trim()
        .replace(/[.\s]+$/, "")
        .toLowerCase(),
    )
    .filter((s): s is string => !!s && s.length >= 2);
  const rows = all<AdRow>(
    `select r.topic_id, r.slug, r.title, r.author_name, r.character_id, r.corporation_id, r.alliance_id,
            r.created_at, r.last_posted_at, r.posts_count, r.closed
       from recruitment_ads r
       left join corporations c on c.id = r.corporation_id
      where r.seeking = 0 and coalesce(c.is_npc, 0) = 0
        and (r.corporation_id = ?${needles.map(() => " or instr(lower(r.title), ?) > 0").join("")})
      order by coalesce(r.last_posted_at, r.created_at) desc`,
    corp.id,
    ...needles,
  );

  const ads: ForumAd[] = [];
  for (const r of rows) {
    let scope: ForumAd["scope"] | null = null;
    let match: ForumAd["match"] = "title";
    if (r.corporation_id === corp.id) {
      scope = "corporation";
      match = "author";
    } else if (mentions(r.title, corp)) {
      scope = "corporation";
    } else if (alliance && r.alliance_id === alliance.id && mentions(r.title, alliance)) {
      scope = "alliance";
      match = "author";
    }
    if (!scope) continue;
    const last = r.last_posted_at ?? r.created_at;
    ads.push({
      topicId: r.topic_id,
      slug: r.slug,
      title: r.title,
      authorName: r.author_name,
      authorId: r.character_id,
      createdAt: r.created_at,
      lastPostedAt: r.last_posted_at,
      postsCount: r.posts_count,
      closed: r.closed === 1,
      active: r.closed !== 1 && last >= now - ACTIVE_WINDOW,
      scope,
      match,
    });
  }
  // Corp-level adverts first; the SQL order (latest post first) holds within each group.
  ads.sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "corporation" ? -1 : 1));
  return {
    ads: ads.slice(0, LIMIT),
    active: ads.some((a) => a.active && a.scope === "corporation"),
    syncedAt,
  };
}

export const forumTopicUrl = (ad: Pick<ForumAd, "slug" | "topicId">) =>
  `https://forums.eveonline.com/t/${ad.slug}/${ad.topicId}`;
