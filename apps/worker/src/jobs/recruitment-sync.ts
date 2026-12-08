import { ensureEntities } from "../lib/entities";
import { HostThrottledError } from "../lib/host-gate";
import { kvGet, kvSet } from "../lib/kv";
import { chunk, nowSec } from "../lib/util";
import { type ForumAd, fetchRecruitmentPage, RECRUITMENT_CATEGORIES } from "../services/recruitment";
import { defineJob } from "./types";

const DAY = 86_400;
/**
 * Only threads with a post in the last half year are read and kept; older ones are never fetched
 * (the boards list by latest activity, so paging stops at the first older thread) and are deleted
 * once they fall out of the window.
 */
const WINDOW = 182 * DAY;
/** After the first pass, re-read until a little before the previous run. */
const OVERLAP = 6 * 3600;
/** Upper bound per board and run; the Recruitment Center fills ~20 pages a month. */
const MAX_PAGES = 80;
/** Re-check the corporation of known posters this often. */
const REAFFILIATE = 7 * DAY;

/**
 * Reads the forum's recruitment boards and ties each advert to the corporation (and alliance) of
 * the character who posted it. Runs alone (concurrency 1) and paces every request through
 * host-gate (one forum page per 1.5 s, shared with bazaar-sync); writes go through the worker's
 * single SQLite connection, one transaction per page.
 */
export const recruitmentSync = defineJob({
  type: "recruitment-sync",
  concurrency: 1,
  schedule: "45 */3 * * *",
  leaseSeconds: 1800,
  async run(_p, { db, esi, log }) {
    const c = db.$client;
    const now = nowSec();
    // A full pass over the window when it was never read or has been widened since; afterwards
    // only what changed since the previous run (plus a little overlap).
    const covered = kvGet<number>(db, "recruitment:window") === WINDOW;
    const last = covered ? kvGet<number>(db, "recruitment:last-sync") : null;
    const stopBefore = Math.max(now - WINDOW, last ? last - OVERLAP : 0);

    const upsert = c.prepare(
      `insert into recruitment_ads
         (topic_id, category_id, slug, title, author_name, seeking, closed, posts_count, created_at,
          last_posted_at, fetched_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(topic_id) do update set
         category_id = excluded.category_id, slug = excluded.slug, title = excluded.title,
         seeking = excluded.seeking, closed = excluded.closed, posts_count = excluded.posts_count,
         last_posted_at = excluded.last_posted_at, fetched_at = excluded.fetched_at`,
    );
    const store = (ads: ForumAd[]) =>
      c.transaction(() => {
        for (const a of ads)
          upsert.run(
            a.topicId,
            a.categoryId,
            a.slug,
            a.title,
            a.authorName,
            a.seeking ? 1 : 0,
            a.closed ? 1 : 0,
            a.postsCount,
            a.createdAt,
            a.lastPostedAt,
            now,
          );
      })();

    const pruned = c
      .prepare("delete from recruitment_ads where coalesce(last_posted_at, created_at) < ?")
      .run(now - WINDOW).changes;

    let pages = 0;
    let threads = 0;
    for (const cat of RECRUITMENT_CATEGORIES) {
      try {
        for (let p = 0; p < MAX_PAGES; p++) {
          const page = await fetchRecruitmentPage(cat.id, p);
          pages++;
          const fresh = page.ads.filter((a) => (a.lastPostedAt ?? a.createdAt) >= now - WINDOW);
          store(fresh);
          threads += fresh.length;
          const oldest = Math.min(...page.ads.map((a) => a.lastPostedAt ?? a.createdAt));
          if (!page.more || page.ads.length === 0 || oldest < stopBefore) break;
        }
      } catch (e) {
        // Rate-limited: stop the run, the runner puts the job back. Other errors skip one board.
        if (e instanceof HostThrottledError) throw e;
        log(`[recruitment-sync] ${cat.label}: ${e instanceof Error ? e.message : e}`);
      }
    }

    // Authors → characters → their corporation and alliance now (once per author).
    const names = (
      c
        .prepare(
          `select distinct author_name n from recruitment_ads
           where resolved_at is null and seeking = 0 limit 2000`,
        )
        .all() as { n: string }[]
    ).map((r) => r.n);
    const setAuthor = c.prepare(
      `update recruitment_ads set character_id = ?, corporation_id = ?, alliance_id = ?, resolved_at = ?
       where author_name = ? and resolved_at is null`,
    );
    let resolved = 0;
    for (const batch of chunk(names, 100)) {
      const res = await esi.ids(batch);
      // 400: a name ESI rejects outright; give the batch up rather than retrying it forever.
      // Anything else (504s are common here): stop for now, the next run picks the rest up.
      if (!res.ok && res.status !== 400) {
        log(`[recruitment-sync] ESI /universe/ids/ -> ${res.status}; resolving the rest next run`);
        break;
      }
      const byName = new Map(
        ((res.ok && res.data.characters) || []).map((ch) => [ch.name.toLowerCase(), ch.id]),
      );
      const ids = [...byName.values()];
      const aff = ids.length ? await esi.affiliation(ids) : null;
      if (aff && !aff.ok) {
        log(`[recruitment-sync] ESI /characters/affiliation/ -> ${aff.status}; resolving the rest next run`);
        break;
      }
      const byChar = new Map((aff?.ok ? aff.data : []).map((a) => [a.character_id, a]));
      ensureEntities(db, "character", ids);
      ensureEntities(
        db,
        "corporation",
        [...byChar.values()].map((a) => a.corporation_id),
      );
      ensureEntities(
        db,
        "alliance",
        [...byChar.values()].map((a) => a.alliance_id),
      );
      c.transaction(() => {
        for (const n of batch) {
          const id = byName.get(n.toLowerCase()) ?? null;
          const a = id ? byChar.get(id) : undefined;
          if (id) resolved++;
          setAuthor.run(id, a?.corporation_id ?? null, a?.alliance_id ?? null, now, n);
        }
      })();
    }

    // Posters change corporation: refresh known authors of live threads once a week (1 request per 1000).
    const stale = (
      c
        .prepare(
          `select distinct character_id id from recruitment_ads
           where character_id is not null and resolved_at < ? and last_posted_at >= ?`,
        )
        .all(now - REAFFILIATE, now - WINDOW) as { id: number }[]
    ).map((r) => r.id);
    const setAffiliation = c.prepare(
      "update recruitment_ads set corporation_id = ?, alliance_id = ?, resolved_at = ? where character_id = ?",
    );
    let refreshed = 0;
    for (const batch of chunk(stale, 1000)) {
      const aff = await esi.affiliation(batch);
      if (!aff.ok) {
        log(`[recruitment-sync] ESI /characters/affiliation/ -> ${aff.status}; refreshing the rest next run`);
        break;
      }
      ensureEntities(
        db,
        "corporation",
        aff.data.map((a) => a.corporation_id),
      );
      ensureEntities(
        db,
        "alliance",
        aff.data.map((a) => a.alliance_id),
      );
      c.transaction(() => {
        for (const a of aff.data)
          setAffiliation.run(a.corporation_id, a.alliance_id ?? null, now, a.character_id);
      })();
      refreshed += aff.data.length;
    }

    kvSet(db, "recruitment:last-sync", now);
    kvSet(db, "recruitment:window", WINDOW);
    log(
      `[recruitment-sync] ${pages} pages, ${threads} threads; ${resolved}/${names.length} new authors resolved, ${refreshed} refreshed, ${pruned} old threads dropped`,
    );
  },
});
