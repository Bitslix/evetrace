import "server-only";
import { assessOwnership, type OwnershipAssessment } from "@evetrace/analysis";
import { cacheLife, cacheTag } from "next/cache";
import { all, kv } from "./db";

export interface BazaarListing {
  topicId: number;
  url: string;
  title: string;
  createdAt: number;
  lastPostedAt: number | null;
  sold: boolean;
  closed: boolean;
  posts: number;
}

export interface Ownership extends OwnershipAssessment {
  listings: BazaarListing[];
  /** When the worker last read the Character Bazaar; null = never. */
  forumCheckedAt: number | null;
}

/** Character Bazaar listings plus killmail and corp patterns → indications of a transfer. */
export async function getOwnership(id: number): Promise<Ownership> {
  "use cache";
  cacheTag(`character:${id}`);
  cacheLife("minutes");

  const listings = all<{
    topic_id: number;
    slug: string;
    title: string;
    created_at: number;
    last_posted_at: number | null;
    sold: number;
    closed: number;
    posts_count: number;
  }>(
    `select topic_id, slug, title, created_at, last_posted_at, sold, closed, posts_count
     from bazaar_listings where character_id = ? and kind = 'wts' order by created_at desc`,
    id,
  ).map((l) => ({
    topicId: l.topic_id,
    url: `https://forums.eveonline.com/t/${l.slug}/${l.topic_id}`,
    title: l.title,
    createdAt: l.created_at,
    lastPostedAt: l.last_posted_at,
    sold: Boolean(l.sold),
    closed: Boolean(l.closed),
    posts: l.posts_count,
  }));
  const killTimes = all<{ t: number }>(
    `select time t from killmail_participants where character_id = ?`,
    id,
  ).map((r) => r.t);
  const corpJoins = all<{ at: number; npc: number }>(
    `select h.start_date at, coalesce(co.is_npc, 0) npc
     from char_corp_history h left join corporations co on co.id = h.corporation_id
     where h.character_id = ? and h.is_deleted = 0`,
    id,
  ).map((j) => ({ at: j.at, npc: Boolean(j.npc) }));

  const assessment = assessOwnership({ listings, killTimes, corpJoins });
  return { ...assessment, listings, forumCheckedAt: kv<number>("bazaar:last-sync")?.value ?? null };
}
