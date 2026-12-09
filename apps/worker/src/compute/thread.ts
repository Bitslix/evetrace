import { parentPort } from "node:worker_threads";
import { openDb } from "@evetrace/db";
import { type ComputeTask, runCompute } from "./tasks";

/**
 * A compute thread (see ComputePool): its own read-only connection to the database, one task at a
 * time. Messages in: `{ id, task }`; out: `{ id, ok: true, result }` or `{ id, ok: false, error }`.
 */
const c = openDb({ readonly: true }).$client;
const db = { all: <T>(sql: string, ...params: unknown[]) => c.prepare(sql).all(...params) as T[] };

parentPort?.on("message", async ({ id, task }: { id: number; task: ComputeTask }) => {
  try {
    parentPort?.postMessage({ id, ok: true, result: await runCompute(db, task) });
  } catch (err) {
    parentPort?.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
