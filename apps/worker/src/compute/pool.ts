import { Worker } from "node:worker_threads";
import type { Db } from "@evetrace/db";
import { type ComputeResult, type ComputeTask, runCompute } from "./tasks";

interface Pending {
  id: number;
  task: ComputeTask;
  resolve(value: unknown): void;
  reject(err: Error): void;
}

interface Slot {
  thread: Worker;
  busy: Pending | null;
}

/**
 * Runs the heavy read-only computations (activity profiles, alt scoring, big scans) on threads of
 * their own.
 * better-sqlite3 is synchronous: on the main thread a 12 s profile stopped the worker from claiming
 * anything else, so a visitor's alt scoring waited behind the 6-hourly round of profiles.
 *
 * WORKER_COMPUTE_THREADS threads (default 3: one each for activity profiles, a visitor's alt
 * scoring and the scheduled alt refresh, so none waits for another), started on first use; 0 runs everything inline on the
 * main connection (tests, tiny setups). A thread that dies fails its task and is replaced.
 */
export class ComputePool {
  private readonly slots: Slot[] = [];
  private readonly queue: Pending[] = [];
  private nextId = 1;
  private closed = false;

  constructor(
    private readonly db: Db,
    private readonly size = Math.max(0, Number(process.env.WORKER_COMPUTE_THREADS ?? 3) || 0),
  ) {}

  run<T extends ComputeTask>(task: T): Promise<ComputeResult<T>> {
    if (this.size === 0) {
      const c = this.db.$client;
      return runCompute(
        { all: <R>(sql: string, ...params: unknown[]) => c.prepare(sql).all(...params) as R[] },
        task,
      ) as Promise<ComputeResult<T>>;
    }
    if (this.closed) return Promise.reject(new Error("compute pool closed"));
    return new Promise((resolve, reject) => {
      this.queue.push({ id: this.nextId++, task, resolve: resolve as (v: unknown) => void, reject });
      this.dispatch();
    });
  }

  /** A read-only query on a compute thread (the connection there cannot write). */
  async all<T>(sql: string, ...params: unknown[]): Promise<T[]> {
    return (await this.run({ task: "read", sql, params })) as T[];
  }

  /** Waits for nothing: running tasks fail, their jobs run again after the lease. */
  async close(): Promise<void> {
    this.closed = true;
    for (const p of this.queue.splice(0)) p.reject(new Error("compute pool closed"));
    await Promise.all(this.slots.splice(0).map((s) => s.thread.terminate()));
  }

  private dispatch(): void {
    while (this.queue.length) {
      let slot = this.slots.find((s) => !s.busy);
      if (!slot && this.slots.length < this.size) slot = this.spawn();
      if (!slot) return;
      const job = this.queue.shift() as Pending;
      slot.busy = job;
      // A busy thread keeps the process alive (graceful shutdown waits for it); an idle one does not.
      slot.thread.ref();
      slot.thread.postMessage({ id: job.id, task: job.task });
    }
  }

  private spawn(): Slot {
    // Workers inherit execArgv, so under tsx the thread loads its TypeScript the same way.
    const thread = new Worker(
      new URL(`./thread${import.meta.url.endsWith(".ts") ? ".ts" : ".js"}`, import.meta.url),
    );
    const slot: Slot = { thread, busy: null };
    thread.unref();
    thread.on("message", (msg: { id: number; ok: boolean; result?: unknown; error?: string }) => {
      const job = slot.busy;
      if (!job || job.id !== msg.id) return;
      slot.busy = null;
      thread.unref();
      if (msg.ok) job.resolve(msg.result);
      else job.reject(new Error(msg.error));
      this.dispatch();
    });
    const fail = (err: Error) => {
      const i = this.slots.indexOf(slot);
      if (i >= 0) this.slots.splice(i, 1);
      slot.busy?.reject(err);
      slot.busy = null;
      if (!this.closed) this.dispatch();
    };
    thread.on("error", fail);
    thread.on("exit", (code) => fail(new Error(`compute thread exited with code ${code}`)));
    this.slots.push(slot);
    return slot;
  }
}

let shared: ComputePool | undefined;

/** The worker's one pool (threads are started on first use). */
export function computePool(db: Db): ComputePool {
  shared ??= new ComputePool(db);
  return shared;
}

export async function closeComputePool(): Promise<void> {
  await shared?.close();
  shared = undefined;
}
