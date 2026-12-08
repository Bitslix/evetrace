import "server-only";
import { get, type Kind, kv } from "./db";

/** Mirrors WorkerHeartbeat in apps/worker/src/runner.ts. */
interface WorkerHeartbeat {
  at: number;
  startedAt: number;
  avgMs: Record<string, number>;
  concurrency: Record<string, number>;
}

/** The worker beats every 15 s: a minute of silence means it is not running. */
const OFFLINE_AFTER = 60;
/** Used until the worker has timed a job of this type. */
const DEFAULT_MS = 1500;

export type RefreshState =
  /** Waiting in the queue behind `ahead` other jobs of the same type. */
  | "queued"
  /** The worker is fetching it right now. */
  | "running"
  /** The last attempt failed; the next one is scheduled for `retryAt`. */
  | "retrying"
  /** Put back without an error (rate limit, or waiting for another job) until `retryAt`. */
  | "deferred"
  /** Gave up after all attempts. */
  | "failed"
  /** No job (yet): it was just finished or has not been requested. */
  | "idle";

export interface RefreshStatus {
  state: RefreshState;
  /** 1-based place in the queue of this job type (running jobs not counted). */
  position: number | null;
  /** Estimated seconds until the data is in, when the worker is running. */
  etaSec: number | null;
  retryAt: number | null;
  /** The worker has beaten within the last minute. */
  workerOnline: boolean;
  /** ESI reported itself offline (daily downtime) at the last check. */
  esiOffline: boolean;
}

interface JobRow {
  id: number;
  priority: number;
  run_at: number;
  attempts: number;
  max_attempts: number;
  locked_until: number | null;
  last_error: string | null;
}

/**
 * Where the worker's fetch of one entity stands: its place in the queue and a rough wait,
 * read live (never cached) so a page polling with router.refresh() sees it move.
 */
export function getRefreshStatus(kind: Kind, id: number): RefreshStatus {
  const type = `refresh-${kind}`;
  return getJobStatus(type, `${type}:${id}`);
}

/** Like getRefreshStatus, for any job type: the job with `dedupeKey` among the queued `type` jobs. */
export function getJobStatus(type: string, dedupeKey: string): RefreshStatus {
  const now = Math.floor(Date.now() / 1000);
  const beat = kv<WorkerHeartbeat>("worker:heartbeat")?.value;
  const workerOnline = Boolean(beat && beat.at > now - OFFLINE_AFTER);
  const esi = kv<{ online: boolean; checkedAt: string }>("esi:status")?.value;
  const esiOffline = Boolean(esi && !esi.online && Date.now() - Date.parse(esi.checkedAt) < 10 * 60_000);
  const base = { position: null, etaSec: null, retryAt: null, workerOnline, esiOffline };

  const job = get<JobRow>(
    `select id, priority, run_at, attempts, max_attempts, locked_until, last_error from jobs where dedupe_key = ?`,
    dedupeKey,
  );
  if (!job) return { state: "idle", ...base };
  if (job.locked_until !== null && job.locked_until >= now) return { state: "running", ...base };
  if (job.attempts >= job.max_attempts) return { state: "failed", ...base };
  if (job.run_at > now)
    return { state: job.last_error === null ? "deferred" : "retrying", ...base, retryAt: job.run_at };

  // Same order the worker claims in (queue.ts: priority, then run_at), id breaks ties.
  const ahead =
    get<{ n: number }>(
      `select count(*) n from jobs
       where type = ? and run_at <= ? and attempts < max_attempts
         and (locked_until is null or locked_until < ?)
         and (priority < ? or (priority = ? and (run_at < ? or (run_at = ? and id < ?))))`,
      type,
      now,
      now,
      job.priority,
      job.priority,
      job.run_at,
      job.run_at,
      job.id,
    )?.n ?? 0;
  const position = ahead + 1;
  if (!workerOnline || !beat) return { state: "queued", ...base, position };
  const ms = beat.avgMs[type] ?? DEFAULT_MS;
  const lanes = Math.max(1, beat.concurrency[type] ?? 1);
  // The worker polls its queue twice a second at most; never promise less than a few seconds.
  const etaSec = Math.max(3, Math.ceil((Math.ceil(position / lanes) * ms) / 1000));
  return { state: "queued", ...base, position, etaSec };
}
