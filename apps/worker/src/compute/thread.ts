import { setPriority } from "node:os";
import { parentPort } from "node:worker_threads";
import { openDb } from "@evetrace/db";
import { computeNice } from "./nice";
import { type ComputeTask, runCompute } from "./tasks";

/**
 * A compute thread (see ComputePool): its own read-only connection to the database, one task at a
 * time. Messages in: `{ id, task }`; out: `{ id, ok: true, result }` or `{ id, ok: false, error }`.
 */

// Behind the web app and the rest of the host (see computeNice).
const nice = computeNice();
if (nice > 0 && process.platform === "linux") {
  try {
    setPriority(nice);
  } catch (err) {
    console.warn(
      `[compute] could not lower the thread's priority: ${err instanceof Error ? err.message : err}`,
    );
  }
}

const c = openDb({ readonly: true }).$client;
const db = { all: <T>(sql: string, ...params: unknown[]) => c.prepare(sql).all(...params) as T[] };

parentPort?.on("message", async ({ id, task }: { id: number; task: ComputeTask }) => {
  try {
    parentPort?.postMessage({ id, ok: true, result: await runCompute(db, task) });
  } catch (err) {
    parentPort?.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
