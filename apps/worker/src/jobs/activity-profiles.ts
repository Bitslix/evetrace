import {
  ACTIVITY_COLUMN,
  ACTIVITY_PRECOMPUTE_MIN_ROWS,
  activityProfileKey,
  activityStateKey,
} from "@evetrace/analysis";
import { computePool } from "../compute/pool";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { defineJob } from "./types";

type GroupKind = "corporation" | "alliance";

/** Priority of the scheduled refresh: behind visitor fetches, ahead of the sweeps (90). */
const SCHEDULED_PRIORITY = 70;

/**
 * Killmail activity profile of one big corporation or alliance, stored in kv_cache for the
 * Activity tab. Computing it takes seconds for the biggest alliances (~1.7M participant rows):
 * that is fine here, but on a page visit it held up the web server for every visitor.
 * Enqueued by `activity-profiles` every few hours, and by the web app (priority 8) when a visitor
 * opens a big profile that is missing or old.
 */
export const activityProfile = defineJob<{ kind: GroupKind; id: number }>({
  type: "activity-profile",
  concurrency: 1,
  leaseSeconds: 300,
  async run({ kind, id }, { db, log }) {
    if (!(kind in ACTIVITY_COLUMN) || !Number.isSafeInteger(id)) return log(`[activity-profile] bad payload`);
    const started = performance.now();
    // On a compute thread: up to ~15 s of synchronous reads must not stall the worker's loop. It
    // counts on from the stored sums: only the participant rows since the last run are read.
    const { data, state, mode, read } = await computePool(db).run({ task: "activity-profile", kind, id });
    // Unchanged: the stored sums still hold (their rowid mark only moves on with the next new row).
    if (mode !== "unchanged") kvSet(db, activityStateKey(kind, id), state);
    kvSet(db, activityProfileKey(kind, id), { at: nowSec(), data });
    log(
      `[activity-profile] ${kind} ${id}: ${data.totals.kills + data.totals.losses} killmails (${mode}, ${read} rows read) in ${Math.round(performance.now() - started)} ms`,
    );
  },
});

/**
 * Every 6 hours: queue a fresh profile for every corporation and alliance with at least
 * ACTIVITY_PRECOMPUTE_MIN_ROWS killmail participant rows (production: ~150 of them). One job
 * each, so the worker never blocks for long at a stretch and visitor fetches can go in between.
 */
export const activityProfiles = defineJob({
  type: "activity-profiles",
  concurrency: 1,
  schedule: "15 */6 * * *",
  async run(_p, { db, queue, log }) {
    const items: {
      payload: { kind: GroupKind; id: number };
      opts: { dedupeKey: string; priority: number };
    }[] = [];
    for (const kind of ["alliance", "corporation"] as const) {
      const col = ACTIVITY_COLUMN[kind];
      // A scan of every participant row (~20 s): on a compute thread, not on the worker's loop.
      const rows = await computePool(db).all<{ id: number }>(
        `select ${col} id from killmail_participants where ${col} is not null
         group by ${col} having count(*) >= ? order by count(*) desc`,
        ACTIVITY_PRECOMPUTE_MIN_ROWS,
      );
      for (const { id } of rows)
        items.push({
          payload: { kind, id },
          opts: { dedupeKey: `activity-profile:${kind}:${id}`, priority: SCHEDULED_PRIORITY },
        });
    }
    queue.enqueueMany("activity-profile", items);
    log(`[activity-profiles] queued ${items.length} profiles`);
  },
});
