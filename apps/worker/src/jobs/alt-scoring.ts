import { type AltScoringKind, altScoringKey } from "@evetrace/analysis";
import { computePool } from "../compute/pool";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { defineJob } from "./types";

/**
 * Possible alts of a character (with the chains one step further) or the alt clusters among a
 * corporation's current members, stored in kv_cache for the web app. Seconds of synchronous
 * SQLite reads for an active character or a big corporation: on a page visit that held up the
 * web server for every visitor, so they run on a compute thread here. Enqueued by the web app when a visitor opens the tab and the
 * stored result is missing or old.
 */
export const altScoringJob = defineJob<{ kind: AltScoringKind; id: number }>({
  type: "alt-scoring",
  concurrency: 1,
  urgent: true,
  leaseSeconds: 300,
  async run({ kind, id }, { db, log }) {
    if ((kind !== "character" && kind !== "corporation") || !Number.isSafeInteger(id))
      return log(`[alt-scoring] bad payload`);
    const started = performance.now();
    // On a compute thread: seconds of synchronous reads must not stall the worker's loop.
    const data = await computePool(db).run({ task: "alt-scoring", kind, id });
    kvSet(db, altScoringKey(kind, id), { at: nowSec(), data });
    const ms = Math.round(performance.now() - started);
    if ("clusters" in data)
      log(
        `[alt-scoring] corporation ${id}: ${data.clusters.length} clusters among ${data.analysed} in ${ms} ms`,
      );
    else
      log(
        `[alt-scoring] character ${id}: ${data.candidates.length} candidates, ${data.linked.length} linked in ${ms} ms`,
      );
  },
});

/** Priority of the scheduled refresh: behind visitor fetches, ahead of the sweeps (90). */
const SCHEDULED_PRIORITY = 75;
/** Corporations scored ahead of a visit: those where the scan reaches its cap of 300 members. */
const PRECOMPUTE_MIN_MEMBERS = 300;

/**
 * Twice a day: queue fresh alt clusters for the corporations with the most tracked members
 * (production: ~70), so their tab opens at once. One job each; the rest are scored on demand.
 */
export const altScorings = defineJob({
  type: "alt-scorings",
  concurrency: 1,
  schedule: "45 */12 * * *",
  async run(_p, { db, queue, log }) {
    const rows = db.$client
      .prepare(
        `select corporation_id id from characters
         where is_biomassed = 0 and name is not null and corporation_id is not null
         group by corporation_id having count(*) >= ? order by count(*) desc`,
      )
      .all(PRECOMPUTE_MIN_MEMBERS) as { id: number }[];
    queue.enqueueMany(
      "alt-scoring",
      rows.map(({ id }) => ({
        payload: { kind: "corporation", id },
        opts: { dedupeKey: `alt-scoring:corporation:${id}`, priority: SCHEDULED_PRIORITY },
      })),
    );
    log(`[alt-scorings] queued ${rows.length} corporations`);
  },
});
