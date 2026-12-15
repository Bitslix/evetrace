import { type AltScoringKind, altScoringKey, type StoredAlts } from "@evetrace/analysis";
import { NPC_CORP_MAX_ID } from "@evetrace/shared";
import { computePool } from "../compute/pool";
import type { JobContext } from "../context";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { defineJob } from "./types";

type Payload = { kind: AltScoringKind; id: number };

/** Scores one character or corporation on a compute thread and stores the result. */
async function score({ kind, id }: Payload, { db, log }: JobContext, tag: string): Promise<void> {
  if ((kind !== "character" && kind !== "corporation") || !Number.isSafeInteger(id))
    return log(`[${tag}] bad payload`);
  const started = performance.now();
  // On a compute thread: seconds of synchronous reads must not stall the worker's loop. A
  // corporation whose members read the same as last time keeps its clusters (see corpAltFingerprint).
  const { data, computedAt, fingerprint, reused } = await computePool(db).run({
    task: "alt-scoring",
    kind,
    id,
  });
  const stored: StoredAlts<typeof data> = {
    at: nowSec(),
    data,
    computedAt,
    ...(fingerprint ? { fingerprint } : {}),
  };
  kvSet(db, altScoringKey(kind, id), stored);
  const ms = Math.round(performance.now() - started);
  if ("clusters" in data)
    log(
      `[${tag}] corporation ${id}: ${data.clusters.length} clusters among ${data.analysed}${reused ? " (kept: members unchanged)" : ""} in ${ms} ms`,
    );
  else
    log(
      `[${tag}] character ${id}: ${data.candidates.length} candidates, ${data.linked.length} linked in ${ms} ms`,
    );
}

/**
 * Possible alts of a character (with the chains one step further) or the alt clusters among a
 * corporation's current members, stored in kv_cache for the web app. Seconds of synchronous
 * SQLite reads for an active character or a big corporation: on a page visit that held up the
 * web server for every visitor, so they run on a compute thread here. Enqueued only by the web app
 * when a visitor opens the tab and the stored result is missing or old: a visitor is waiting, so
 * this type has a slot of its own (scheduled refreshes use {@link altScoringScheduled}).
 */
export const altScoringJob = defineJob<Payload>({
  type: "alt-scoring",
  concurrency: 1,
  urgent: true,
  leaseSeconds: 300,
  run: (payload, ctx) => score(payload, ctx, "alt-scoring"),
});

/**
 * The same scoring for the scheduled refresh of big corporations. A type of its own, so a round of
 * a hundred corporations (seconds each) never makes a visitor wait for a free slot, and never
 * counts against the cap the web app keeps on visitor requests.
 */
export const altScoringScheduled = defineJob<Payload>({
  type: "alt-scoring-scheduled",
  concurrency: 1,
  leaseSeconds: 300,
  run: (payload, ctx) => score(payload, ctx, "alt-scoring-scheduled"),
});

/** Priority of the scheduled refresh: behind visitor fetches, ahead of the sweeps (90). */
const SCHEDULED_PRIORITY = 75;
/** Corporations scored ahead of a visit: those where the scan reaches its cap of 300 members. */
const PRECOMPUTE_MIN_MEMBERS = 300;

/**
 * Twice a day: queue fresh alt clusters for the player corporations with the most tracked members,
 * so their tab opens at once. NPC corporations are left out: thousands of unrelated new players
 * pass through the starter corps, and clusters among them say nothing (a visitor can still ask).
 * One job each; the rest are scored on demand.
 */
export const altScorings = defineJob({
  type: "alt-scorings",
  concurrency: 1,
  schedule: "45 */12 * * *",
  async run(_p, { db, queue, log }) {
    const rows = await computePool(db).all<{ id: number }>(
      `select corporation_id id from characters
       where is_biomassed = 0 and name is not null and corporation_id > ?
       group by corporation_id having count(*) >= ? order by count(*) desc`,
      NPC_CORP_MAX_ID,
      PRECOMPUTE_MIN_MEMBERS,
    );
    queue.enqueueMany(
      "alt-scoring-scheduled",
      rows.map(({ id }) => ({
        payload: { kind: "corporation", id },
        opts: { dedupeKey: `alt-scoring-scheduled:corporation:${id}`, priority: SCHEDULED_PRIORITY },
      })),
    );
    log(`[alt-scorings] queued ${rows.length} corporations`);
  },
});
