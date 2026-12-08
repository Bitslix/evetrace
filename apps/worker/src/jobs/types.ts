import type { JobContext } from "../context";

export interface JobDefinition<P = Record<string, unknown>> {
  type: string;
  /** Max parallel runs of this job type. */
  concurrency: number;
  /** Cron expression (UTC) – the scheduler enqueues one run per tick (deduplicated). */
  schedule?: string;
  /** Skip scheduling in development (e.g. aggressive discovery). */
  productionOnly?: boolean;
  /** Seconds a claimed job may run before another worker may pick it up again. */
  leaseSeconds?: number;
  run(payload: P, ctx: JobContext): Promise<void>;
}

export function defineJob<P = Record<string, unknown>>(def: JobDefinition<P>): JobDefinition<P> {
  return def;
}
