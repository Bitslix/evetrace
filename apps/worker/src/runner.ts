import { jobRuns } from "@evetrace/db";
import { EsiThrottledError } from "@evetrace/esi";
import { Cron } from "croner";
import { sql } from "drizzle-orm";
import type { JobContext } from "./context";
import { JobDeferredError, type JobDefinition } from "./jobs/types";
import { HostThrottledError } from "./lib/host-gate";
import { kvSet } from "./lib/kv";
import type { ClaimedJob } from "./queue";

/**
 * Queue bookkeeping after a job (complete, retry, run stats). If it fails – say the database stayed
 * locked past busy_timeout – log it and carry on: the job's lease expires and it runs again later,
 * which beats an unhandled rejection taking the whole worker down.
 */
function settle(log: (msg: string) => void, type: string, write: () => void): void {
  try {
    write();
  } catch (err) {
    log(`[${type}] queue update failed: ${err instanceof Error ? err.message : err}`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** kv_cache key the web app reads to tell whether the worker is alive and how fast it drains. */
export const HEARTBEAT_KEY = "worker:heartbeat";
const HEARTBEAT_MS = 15_000;

export interface WorkerHeartbeat {
  /** Unix seconds of the last beat; the web app treats the worker as offline after ~1 minute. */
  at: number;
  startedAt: number;
  /** Average run time per job type in ms (moving average over recent runs). */
  avgMs: Record<string, number>;
  /** Parallel runs per job type. */
  concurrency: Record<string, number>;
}

/**
 * Worker main loop: schedules recurring jobs and drains the queue with per-type concurrency
 * and a global cap. Stops gracefully on SIGINT/SIGTERM (running jobs finish first).
 */
export class Runner {
  private readonly running = new Map<string, number>();
  private readonly inFlight = new Set<Promise<void>>();
  /** Running jobs that are not urgent; they may not use the reserved slots. */
  private regular = 0;
  private readonly crons: Cron[] = [];
  private readonly avgMs = new Map<string, number>();
  private readonly startedAt = Math.floor(Date.now() / 1000);
  private lastBeat = 0;
  private stopping = false;

  constructor(
    private readonly ctx: JobContext,
    // biome-ignore lint/suspicious/noExplicitAny: heterogeneous payload types
    private readonly defs: JobDefinition<any>[],
    private readonly globalConcurrency = Number(process.env.WORKER_CONCURRENCY ?? 8),
    /** Slots only urgent (visitor) jobs may use. */
    private readonly reserved = Math.min(
      Number(process.env.WORKER_RESERVED_SLOTS ?? 2),
      Number(process.env.WORKER_CONCURRENCY ?? 8) - 1,
    ),
  ) {}

  startSchedules(): void {
    for (const def of this.defs) {
      if (!def.schedule) continue;
      if (def.productionOnly && this.ctx.isDev) {
        this.ctx.log(`[scheduler] ${def.type} skipped (production only)`);
        continue;
      }
      const enqueue = () =>
        this.ctx.queue.enqueue(def.type, {}, { dedupeKey: `schedule:${def.type}`, priority: 80 });
      this.crons.push(new Cron(def.schedule, { timezone: "UTC", protect: true }, enqueue));
      enqueue(); // run once at startup
      this.ctx.log(`[scheduler] ${def.type} @ "${def.schedule}"`);
    }
  }

  /** Tell the web app the worker is alive (queue positions, wait estimates). */
  private beat(): void {
    if (Date.now() - this.lastBeat < HEARTBEAT_MS) return;
    this.lastBeat = Date.now();
    const beat: WorkerHeartbeat = {
      at: Math.floor(this.lastBeat / 1000),
      startedAt: this.startedAt,
      avgMs: Object.fromEntries([...this.avgMs].map(([t, ms]) => [t, Math.round(ms)])),
      concurrency: Object.fromEntries(this.defs.map((d) => [d.type, d.concurrency])),
    };
    try {
      kvSet(this.ctx.db, HEARTBEAT_KEY, beat);
    } catch (err) {
      this.ctx.log(`[worker] heartbeat failed: ${err instanceof Error ? err.message : err}`);
    }
  }

  async loop(): Promise<void> {
    while (!this.stopping) {
      this.beat();
      let started = 0;
      for (const def of this.defs) {
        const free = Math.min(
          def.concurrency - (this.running.get(def.type) ?? 0),
          this.globalConcurrency - this.inFlight.size,
          def.urgent ? Number.POSITIVE_INFINITY : this.globalConcurrency - this.reserved - this.regular,
        );
        if (free <= 0) continue;
        let claimed: ClaimedJob[];
        try {
          claimed = this.ctx.queue.claim(def.type, free, def.leaseSeconds);
        } catch (err) {
          // A locked database (or any other hiccup) must not end the loop: try again next round.
          this.ctx.log(`[worker] claim ${def.type} failed: ${err instanceof Error ? err.message : err}`);
          continue;
        }
        for (const job of claimed) {
          started++;
          this.track(def, job);
        }
      }
      await sleep(started > 0 ? 50 : 500);
    }
    await Promise.allSettled([...this.inFlight]);
  }

  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous payload types
  private track(def: JobDefinition<any>, job: ClaimedJob) {
    this.running.set(def.type, (this.running.get(def.type) ?? 0) + 1);
    if (!def.urgent) this.regular++;
    const p = this.execute(def, job).finally(() => {
      this.running.set(def.type, (this.running.get(def.type) ?? 1) - 1);
      if (!def.urgent) this.regular--;
      this.inFlight.delete(p);
    });
    this.inFlight.add(p);
  }

  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous payload types
  async execute(def: JobDefinition<any>, job: ClaimedJob): Promise<void> {
    const { queue, log } = this.ctx;
    const started = new Date();
    try {
      await def.run(job.payload, this.ctx);
      settle(log, def.type, () => queue.complete(job.id));
      const ms = Date.now() - started.getTime();
      const prev = this.avgMs.get(def.type);
      this.avgMs.set(def.type, prev === undefined ? ms : prev * 0.8 + ms * 0.2);
      this.recordRun(def.type, started, "ok");
    } catch (err) {
      if (
        err instanceof EsiThrottledError ||
        err instanceof HostThrottledError ||
        err instanceof JobDeferredError
      ) {
        // Rate-limited or waiting for another job: put it back without counting the attempt.
        settle(log, def.type, () => queue.defer(job, Math.ceil(err.retryAfterMs / 1000)));
        if (err instanceof HostThrottledError) log(`[${def.type}] ${err.message}`);
        return;
      }
      settle(log, def.type, () => queue.fail(job, err));
      this.recordRun(def.type, started, "error", err);
      log(
        `[${def.type}] job ${job.id} failed (attempt ${job.attempts}): ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  private recordRun(type: string, startedAt: Date, status: string, err?: unknown) {
    const finishedAt = new Date();
    const lastError = err ? String(err instanceof Error ? err.message : err).slice(0, 1000) : null;
    settle(this.ctx.log, type, () =>
      this.ctx.db
        .insert(jobRuns)
        .values({
          type,
          lastStartedAt: startedAt,
          lastFinishedAt: finishedAt,
          lastStatus: status,
          lastError,
          runCount: 1,
        })
        .onConflictDoUpdate({
          target: jobRuns.type,
          set: {
            lastStartedAt: startedAt,
            lastFinishedAt: finishedAt,
            lastStatus: status,
            lastError,
            runCount: sql`${jobRuns.runCount} + 1`,
          },
        })
        .run(),
    );
  }

  stop(): void {
    if (this.stopping) return;
    this.stopping = true;
    for (const c of this.crons) c.stop();
    this.ctx.log(`[worker] stopping, waiting for ${this.inFlight.size} running job(s)...`);
  }
}
