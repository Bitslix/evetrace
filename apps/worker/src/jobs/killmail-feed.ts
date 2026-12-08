import { kvGet, kvSet } from "../lib/kv";
import { sleep } from "../lib/util";
import { ingestKillmail } from "../services/killmails";
import { r2z2Fetch, r2z2Head } from "../services/zkill";
import { defineJob } from "./types";

/** If the stored position fell this far behind (worker was down), skip ahead. */
const MAX_BACKLOG = 20_000;
const RUN_SECONDS = 50;

/**
 * Replaces cron/poll_r2.js. Reads the zKillboard R2Z2 feed sequentially and – unlike the old job,
 * which only harvested ids – stores every killmail with all participants and updates the
 * activity/co-pilot aggregates. The position survives restarts (kv `r2z2:sequence`), and gaps
 * below the head are skipped instead of stalling the feed.
 */
export default defineJob({
  type: "killmail-feed",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 120,
  async run(_p, { db, log }) {
    const deadline = Date.now() + RUN_SECONDS * 1000;
    let head = await r2z2Head();
    let seq = kvGet<{ seq: number }>(db, "r2z2:sequence")?.seq ?? head;
    if (head - seq > MAX_BACKLOG) {
      log(`[killmail-feed] ${head - seq} behind, skipping to ${head - MAX_BACKLOG}`);
      seq = head - MAX_BACKLOG;
    }

    let stored = 0;
    let skipped = 0;
    let discovered = 0;
    while (Date.now() < deadline) {
      const pkg = await r2z2Fetch(seq);
      if (pkg) {
        const r = ingestKillmail(db, pkg.esi, pkg.zkb);
        if (r.inserted) stored++;
        discovered += r.newCharacters.length;
        seq = pkg.sequence_id + 1;
        kvSet(db, "r2z2:sequence", { seq });
        continue; // host-gate keeps R2Z2 at 10 requests/s (limit: 15/s, else a one-hour ban)
      }
      if (seq < head) {
        skipped++;
        seq++;
        continue;
      }
      head = await r2z2Head();
      if (seq >= head) {
        await sleep(6000); // caught up – wait for new kills
        head = await r2z2Head();
      }
    }
    kvSet(db, "r2z2:sequence", { seq });
    if (stored || skipped) {
      log(
        `[killmail-feed] stored=${stored} skipped=${skipped} new-chars=${discovered} seq=${seq} head=${head}`,
      );
    }
  },
});
