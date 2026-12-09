import {
  ALT_SCORING_REFRESH_S,
  type AltScoringKind,
  altScoring,
  altScoringKey,
  type CharacterAlts,
  type CorpAlts,
} from "@evetrace/analysis";
import { kvGet, kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { defineJob } from "./types";

/**
 * Possible alts of a character (with the chains one step further) or the alt clusters among a
 * corporation's current members, stored in kv_cache for the web app. Seconds of synchronous
 * SQLite reads for an active character or a big corporation: on a page visit that held up the
 * web server for every visitor. Enqueued by the web app when a visitor opens the tab and the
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
    const c = db.$client;
    const scoring = altScoring({ all: (sql, ...params) => c.prepare(sql).all(...params) as never });
    const started = performance.now();
    if (kind === "corporation") {
      const data: CorpAlts = scoring.corpAltClusters(id);
      kvSet(db, altScoringKey(kind, id), { at: nowSec(), data });
      return log(
        `[alt-scoring] corporation ${id}: ${data.clusters.length} clusters among ${data.analysed} in ${Math.round(performance.now() - started)} ms`,
      );
    }
    const candidates = scoring.altCandidates(id);
    // The chains need the candidates' own lists: a fresh stored one is used as it is.
    const fresh = nowSec() - ALT_SCORING_REFRESH_S;
    const linked = candidates.length
      ? await scoring.linkedAlts(id, candidates, (other) => {
          const stored = kvGet<{ at: number; data: CharacterAlts }>(db, altScoringKey("character", other));
          return stored && stored.at > fresh ? stored.data.candidates : scoring.altCandidates(other);
        })
      : [];
    const data: CharacterAlts = { candidates, linked };
    kvSet(db, altScoringKey(kind, id), { at: nowSec(), data });
    log(
      `[alt-scoring] character ${id}: ${candidates.length} candidates, ${linked.length} linked in ${Math.round(performance.now() - started)} ms`,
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
