import {
  ACTIVITY_COLUMN,
  type ActivityData,
  type ActivityKind,
  ALT_SCORING_REFRESH_S,
  type AltScoringKind,
  altScoring,
  altScoringKey,
  buildActivityProfile,
  type CharacterAlts,
  type CorpAlts,
  type SqlReader,
} from "@evetrace/analysis";

/**
 * Computations that keep SQLite and the CPU busy for seconds at a stretch. They only read, so a
 * compute thread can run them on its own connection while the worker's event loop goes on
 * claiming jobs (see ComputePool).
 */
export type ComputeTask =
  | { task: "activity-profile"; kind: ActivityKind; id: number }
  | { task: "alt-scoring"; kind: AltScoringKind; id: number }
  /** One read-only query: a full scan of a big table that would stall the loop for seconds. */
  | { task: "read"; sql: string; params: unknown[] };

export interface ComputeResults {
  "activity-profile": ActivityData;
  "alt-scoring": CharacterAlts | CorpAlts;
  read: unknown[];
}

export type ComputeResult<T extends ComputeTask> = ComputeResults[T["task"]];

const nowSec = () => Math.floor(Date.now() / 1000);

export async function runCompute(
  db: SqlReader,
  t: ComputeTask,
): Promise<ComputeResults[ComputeTask["task"]]> {
  switch (t.task) {
    case "activity-profile":
      if (!(t.kind in ACTIVITY_COLUMN)) throw new Error(`bad kind ${t.kind}`);
      return buildActivityProfile(db, t.kind, t.id);
    case "alt-scoring":
      return altScores(db, t.kind, t.id);
    case "read":
      return db.all(t.sql, ...t.params);
  }
}

async function altScores(db: SqlReader, kind: AltScoringKind, id: number): Promise<CharacterAlts | CorpAlts> {
  const scoring = altScoring(db);
  if (kind === "corporation") return scoring.corpAltClusters(id);
  if (kind !== "character") throw new Error(`bad kind ${kind}`);
  const candidates = scoring.altCandidates(id);
  // The chains need the candidates' own lists: a fresh stored one is used as it is.
  const fresh = nowSec() - ALT_SCORING_REFRESH_S;
  const linked = candidates.length
    ? await scoring.linkedAlts(id, candidates, (other) => {
        const [row] = db.all<{ json: string }>(
          `select json from kv_cache where key = ?`,
          altScoringKey("character", other),
        );
        const stored = row ? (JSON.parse(row.json) as { at: number; data: CharacterAlts }) : undefined;
        return stored && stored.at > fresh ? stored.data.candidates : scoring.altCandidates(other);
      })
    : [];
  return { candidates, linked };
}
