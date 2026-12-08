import type { JobContext } from "../context";

export interface JobDefinition<P = Record<string, unknown>> {
  type: string;
  /** Max parallel runs of this job type. */
  concurrency: number;
  /** Cron expression (UTC) – the scheduler enqueues one run per tick (deduplicated). */
  schedule?: string;
  /** Skip scheduling in development (e.g. aggressive discovery). */
  productionOnly?: boolean;
  /**
   * A visitor is waiting for it (page fetches): may use the worker slots held back from all
   * other jobs, so a long sweep or feed never makes a visitor wait for a free slot.
   */
  urgent?: boolean;
  /** Seconds a claimed job may run before another worker may pick it up again. */
  leaseSeconds?: number;
  run(payload: P, ctx: JobContext): Promise<void>;
}

export function defineJob<P = Record<string, unknown>>(def: JobDefinition<P>): JobDefinition<P> {
  return def;
}

/**
 * Thrown by a job that cannot run yet (it waits for another job): the runner puts it back after
 * `retryAfterMs` without counting the attempt, the same as for a rate limit.
 */
export class JobDeferredError extends Error {
  constructor(
    public readonly retryAfterMs: number,
    reason = "deferred",
  ) {
    super(reason);
    this.name = "JobDeferredError";
  }
}
