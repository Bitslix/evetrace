import { jobRuns } from "@evetrace/db";
import { EsiThrottledError } from "@evetrace/esi";
import { Cron } from "croner";
import { sql } from "drizzle-orm";
import type { JobContext } from "./context";
import type { JobDefinition } from "./jobs/types";
import type { ClaimedJob } from "./queue";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Worker main loop: schedules recurring jobs and drains the queue with per-type concurrency
 * and a global cap. Stops gracefully on SIGINT/SIGTERM (running jobs finish first).
 */
export class Runner {
  private readonly running = new Map<string, number>();
  private readonly inFlight = new Set<Promise<void>>();
  private readonly crons: Cron[] = [];
  private stopping = false;

  constructor(
    private readonly ctx: JobContext,
    // biome-ignore lint/suspicious/noExplicitAny: heterogeneous payload types
    private readonly defs: JobDefinition<any>[],
    private readonly globalConcurrency = Number(process.env.WORKER_CONCURRENCY ?? 8),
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

  async loop(): Promise<void> {
    while (!this.stopping) {
      let started = 0;
      for (const def of this.defs) {
        const free = Math.min(
          def.concurrency - (this.running.get(def.type) ?? 0),
          this.globalConcurrency - this.inFlight.size,
        );
        if (free <= 0) continue;
        for (const job of this.ctx.queue.claim(def.type, free, def.leaseSeconds)) {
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
    const p = this.execute(def, job).finally(() => {
      this.running.set(def.type, (this.running.get(def.type) ?? 1) - 1);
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
      queue.complete(job.id);
      this.recordRun(def.type, started, "ok");
    } catch (err) {
      if (err instanceof EsiThrottledError) {
        queue.defer(job, Math.ceil(err.retryAfterMs / 1000));
        return;
      }
      queue.fail(job, err);
      this.recordRun(def.type, started, "error", err);
      log(
        `[${def.type}] job ${job.id} failed (attempt ${job.attempts}): ${err instanceof Error ? err.message : err}`,
      );
    }
  }

  private recordRun(type: string, startedAt: Date, status: string, err?: unknown) {
    const finishedAt = new Date();
    const lastError = err ? String(err instanceof Error ? err.message : err).slice(0, 1000) : null;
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
      .run();
  }

  stop(): void {
    if (this.stopping) return;
    this.stopping = true;
    for (const c of this.crons) c.stop();
    this.ctx.log(`[worker] stopping, waiting for ${this.inFlight.size} running job(s)...`);
  }
}
