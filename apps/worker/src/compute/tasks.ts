import { createHash } from "node:crypto";
import {
  ACTIVITY_COLUMN,
  type ActivityKind,
  type ActivityRefresh,
  type ActivityState,
  ALT_SCORING_REFRESH_S,
  type AltScoringKind,
  activityStateKey,
  altScoring,
  altScoringKey,
  type CharacterAlts,
  CORP_ALTS_REUSE_MAX_S,
  type CorpAlts,
  refreshActivityProfile,
  type SqlReader,
  type StoredAlts,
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
  /** The profile and the sums behind it, counted on from the stored ones where it can. */
  "activity-profile": ActivityRefresh;
  "alt-scoring": AltScores;
  read: unknown[];
}

export type ComputeResult<T extends ComputeTask> = ComputeResults[T["task"]];

const nowSec = () => Math.floor(Date.now() / 1000);

/** A kv_cache value, read on the compute thread's own connection. */
function stored<T>(db: SqlReader, key: string): T | undefined {
  const [row] = db.all<{ json: string }>(`select json from kv_cache where key = ?`, key);
  return row ? (JSON.parse(row.json) as T) : undefined;
}

export async function runCompute(
  db: SqlReader,
  t: ComputeTask,
): Promise<ComputeResults[ComputeTask["task"]]> {
  switch (t.task) {
    case "activity-profile":
      if (!(t.kind in ACTIVITY_COLUMN)) throw new Error(`bad kind ${t.kind}`);
      return refreshActivityProfile(
        db,
        t.kind,
        t.id,
        stored<ActivityState>(db, activityStateKey(t.kind, t.id)),
      );
    case "alt-scoring":
      return altScores(db, t.kind, t.id);
    case "read":
      return db.all(t.sql, ...t.params);
  }
}

export interface AltScores {
  data: CharacterAlts | CorpAlts;
  /** When `data` was scored: now, or earlier when the stored result was kept. */
  computedAt: number;
  /** Corporations: hash of corpAltFingerprint, stored along. */
  fingerprint?: string;
  /** The stored result still held (same fingerprint): nothing was scored. */
  reused: boolean;
}

async function altScores(db: SqlReader, kind: AltScoringKind, id: number): Promise<AltScores> {
  const scoring = altScoring(db);
  const now = nowSec();
  if (kind === "corporation") {
    const fingerprint = createHash("sha256").update(scoring.corpAltFingerprint(id, now)).digest("base64url");
    const prev = stored<StoredAlts<CorpAlts>>(db, altScoringKey("corporation", id));
    const computedAt = prev?.computedAt ?? prev?.at ?? 0;
    if (prev?.fingerprint === fingerprint && now - computedAt < CORP_ALTS_REUSE_MAX_S)
      return { data: prev.data, computedAt, fingerprint, reused: true };
    return { data: scoring.corpAltClusters(id), computedAt: now, fingerprint, reused: false };
  }
  if (kind !== "character") throw new Error(`bad kind ${kind}`);
  const candidates = scoring.altCandidates(id);
  // The chains need the candidates' own lists: a fresh stored one is used as it is.
  const fresh = now - ALT_SCORING_REFRESH_S;
  const linked = candidates.length
    ? await scoring.linkedAlts(id, candidates, (other) => {
        const prev = stored<StoredAlts<CharacterAlts>>(db, altScoringKey("character", other));
        return prev && prev.at > fresh ? prev.data.candidates : scoring.altCandidates(other);
      })
    : [];
  return { data: { candidates, linked }, computedAt: now, reused: false };
}
