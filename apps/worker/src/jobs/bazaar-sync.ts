import { ensureEntities } from "../lib/entities";
import { kvGet, kvSet } from "../lib/kv";
import { chunk, nowSec, sleep } from "../lib/util";
import { type BazaarTopic, fetchBazaarPage } from "../services/bazaar";
import { defineJob } from "./types";

/** Pages re-read every run: the list is sorted by latest activity, so new and bumped threads are here. */
const FRESH_PAGES = 3;
/** Older pages read per run until the end of the category is reached. */
const BACKFILL_PAGES = 25;
/** A full pass is repeated after this long, to catch titles edited to "sold" much later. */
const FULL_PASS_EVERY = 30 * 86_400;
/** Be polite to the forum: one request every 1.5 s. */
const PAGE_DELAY_MS = 1500;

interface Backfill {
  next: number | null;
  doneAt: number | null;
}

/**
 * Reads the official forum's Character Bazaar. A sale thread is posted by the character itself,
 * so its author's name is resolved to a character id. The result is an indication of a transfer
 * only; the web shows it as such.
 */
export const bazaarSync = defineJob({
  type: "bazaar-sync",
  concurrency: 1,
  schedule: "25 */3 * * *",
  leaseSeconds: 1800,
  async run(_p, { db, esi, log }) {
    const c = db.$client;
    const now = nowSec();
    let backfill = kvGet<Backfill>(db, "bazaar:backfill") ?? { next: FRESH_PAGES, doneAt: null };
    if (backfill.next === null && (backfill.doneAt ?? 0) < now - FULL_PASS_EVERY)
      backfill = { next: FRESH_PAGES, doneAt: backfill.doneAt };

    const upsert = c.prepare(
      `insert into bazaar_listings
         (topic_id, slug, title, author_name, kind, sold, closed, posts_count, created_at, last_posted_at, fetched_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(topic_id) do update set
         slug = excluded.slug, title = excluded.title, kind = excluded.kind, sold = excluded.sold,
         closed = excluded.closed, posts_count = excluded.posts_count,
         last_posted_at = excluded.last_posted_at, fetched_at = excluded.fetched_at`,
    );
    const store = (topics: BazaarTopic[]) =>
      c.transaction(() => {
        for (const t of topics)
          upsert.run(
            t.topicId,
            t.slug,
            t.title,
            t.authorName,
            t.kind,
            t.sold ? 1 : 0,
            t.closed ? 1 : 0,
            t.postsCount,
            t.createdAt,
            t.lastPostedAt,
            now,
          );
      })();

    let pages = 0;
    let topics = 0;
    for (let p = 0; p < FRESH_PAGES; p++) {
      const page = await fetchBazaarPage(p);
      store(page.topics);
      pages++;
      topics += page.topics.length;
      if (!page.more) break;
      await sleep(PAGE_DELAY_MS);
    }
    if (backfill.next !== null) {
      const end = backfill.next + BACKFILL_PAGES;
      let p = backfill.next;
      for (; p < end; p++) {
        await sleep(PAGE_DELAY_MS);
        const page = await fetchBazaarPage(p);
        store(page.topics);
        pages++;
        topics += page.topics.length;
        if (!page.more) {
          backfill = { next: null, doneAt: now };
          break;
        }
      }
      if (backfill.next !== null) backfill = { ...backfill, next: p };
    }
    kvSet(db, "bazaar:backfill", backfill);

    // Author names → character ids. Names ESI does not know (renamed, biomassed) stay null.
    const names = (
      c
        .prepare(
          `select distinct author_name n from bazaar_listings where resolved_at is null and kind = 'wts' limit 5000`,
        )
        .all() as { n: string }[]
    ).map((r) => r.n);
    const setId = c.prepare(
      `update bazaar_listings set character_id = ?, resolved_at = ? where author_name = ? and resolved_at is null and kind = 'wts'`,
    );
    let resolved = 0;
    for (const batch of chunk(names, 100)) {
      const res = await esi.ids(batch);
      // 400: a name ESI rejects outright; give the batch up rather than retrying it forever.
      if (!res.ok && res.status !== 400)
        throw new Error(`ESI /universe/ids/ -> ${res.status} ${res.error ?? ""}`);
      const byName = new Map(
        ((res.ok && res.data.characters) || []).map((ch) => [ch.name.toLowerCase(), ch.id]),
      );
      ensureEntities(db, "character", byName.values());
      c.transaction(() => {
        for (const n of batch) {
          const id = byName.get(n.toLowerCase()) ?? null;
          if (id) resolved++;
          setId.run(id, now, n);
        }
      })();
    }

    kvSet(db, "bazaar:last-sync", now);
    log(
      `[bazaar-sync] ${pages} pages, ${topics} threads; ${resolved}/${names.length} new authors resolved; backfill ${
        backfill.next === null ? "complete" : `at page ${backfill.next}`
      }`,
    );
  },
});
