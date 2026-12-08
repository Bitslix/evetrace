import type { Db } from "@evetrace/db";

export interface EnqueueOptions {
  /** Pending jobs with the same key are not duplicated. */
  dedupeKey?: string;
  /** Lower runs first. Default 100; user-triggered work should use ~10. */
  priority?: number;
  runAt?: Date;
  maxAttempts?: number;
}

export interface ClaimedJob {
  id: number;
  type: string;
  payload: unknown;
  attempts: number;
}

const now = () => Math.floor(Date.now() / 1000);

/**
 * Persistent job queue on SQLite. better-sqlite3 is synchronous, so claim/update inside one
 * transaction is atomic; WAL keeps readers (web app) unblocked.
 */
export class JobQueue {
  private readonly insert;
  private readonly selectReady;
  private readonly lock;
  private readonly remove;
  private readonly retry;

  constructor(private readonly db: Db) {
    const c = db.$client;
    this.insert = c.prepare(
      `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       values (?, ?, ?, ?, ?, ?, ?)
       on conflict(dedupe_key) do update set
         priority = min(jobs.priority, excluded.priority),
         run_at = min(jobs.run_at, excluded.run_at),
         -- A job that used up its attempts gets a fresh start when it is asked for again;
         -- otherwise a scheduled job that failed five times would never run again.
         attempts = case when jobs.attempts >= jobs.max_attempts then 0 else jobs.attempts end`,
    );
    this.selectReady = c.prepare(
      `select id, type, payload, attempts from jobs
       where type = ? and run_at <= ? and attempts < max_attempts
         and (locked_until is null or locked_until < ?)
       order by priority, run_at limit ?`,
    );
    this.lock = c.prepare(`update jobs set locked_until = ?, attempts = attempts + 1 where id = ?`);
    this.remove = c.prepare(`delete from jobs where id = ?`);
    this.retry = c.prepare(`update jobs set locked_until = null, run_at = ?, last_error = ? where id = ?`);
  }

  enqueue(type: string, payload: unknown = {}, opts: EnqueueOptions = {}): void {
    this.insert.run(
      type,
      opts.dedupeKey ?? null,
      JSON.stringify(payload ?? {}),
      opts.priority ?? 100,
      Math.floor((opts.runAt?.getTime() ?? Date.now()) / 1000),
      opts.maxAttempts ?? 5,
      now(),
    );
  }

  enqueueMany(type: string, items: { payload: unknown; opts?: EnqueueOptions }[]): void {
    this.db.$client.transaction(() => {
      for (const it of items) this.enqueue(type, it.payload, it.opts);
    })();
  }

  claim(type: string, limit: number, leaseSeconds = 300): ClaimedJob[] {
    return this.db.$client.transaction(() => {
      const t = now();
      const rows = this.selectReady.all(type, t, t, limit) as {
        id: number;
        type: string;
        payload: string;
        attempts: number;
      }[];
      for (const r of rows) this.lock.run(t + leaseSeconds, r.id);
      return rows.map((r) => ({
        id: r.id,
        type: r.type,
        payload: JSON.parse(r.payload),
        attempts: r.attempts + 1,
      }));
    })();
  }

  complete(id: number): void {
    this.remove.run(id);
  }

  /** Exponential backoff: 30s, 2m, 8m, 32m, ... */
  fail(job: ClaimedJob, error: unknown, delaySeconds?: number): void {
    const delay = delaySeconds ?? 30 * 4 ** Math.max(0, job.attempts - 1);
    const msg = error instanceof Error ? `${error.message}` : String(error);
    this.retry.run(now() + delay, msg.slice(0, 1000), job.id);
  }

  /** Put a job back without counting the attempt (e.g. ESI paused / downtime). */
  defer(job: ClaimedJob, delaySeconds: number): void {
    this.db.$client
      .prepare(`update jobs set locked_until = null, attempts = attempts - 1, run_at = ? where id = ?`)
      .run(now() + delaySeconds, job.id);
  }

  stats(): { type: string; pending: number; running: number; failed: number }[] {
    const t = now();
    return this.db.$client
      .prepare(
        `select type,
           sum(case when attempts < max_attempts and (locked_until is null or locked_until < ?) then 1 else 0 end) as pending,
           sum(case when locked_until >= ? then 1 else 0 end) as running,
           sum(case when attempts >= max_attempts then 1 else 0 end) as failed
         from jobs group by type order by type`,
      )
      .all(t, t) as { type: string; pending: number; running: number; failed: number }[];
  }
}
