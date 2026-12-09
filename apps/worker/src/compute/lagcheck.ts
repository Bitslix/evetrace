/**
 * Manual check: runs heavy computations inline and on compute threads against DATABASE_URL (read
 * only), and reports how long the event loop stalled. `tsx src/compute/lagcheck.ts kind:id …`
 * with kind one of alliance, corporation (activity + alt clusters) or character (alts).
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import { openDb } from "@evetrace/db";
import { ComputePool } from "./pool";
import type { ComputeTask } from "./tasks";

const db = openDb({ readonly: true });
const tasks: ComputeTask[] = process.argv.slice(2).flatMap((arg): ComputeTask[] => {
  const [kind, raw] = arg.split(":");
  const id = Number(raw);
  if (kind === "character") return [{ task: "alt-scoring", kind, id }];
  if (kind === "alliance") return [{ task: "activity-profile", kind, id }];
  if (kind === "corporation")
    return [
      { task: "activity-profile", kind, id },
      { task: "alt-scoring", kind, id },
    ];
  throw new Error(`bad argument ${arg}`);
});

async function measure(pool: ComputePool, label: string) {
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  // Let the delay timer arm first: inline work starts without yielding.
  await new Promise((r) => setTimeout(r, 50));
  const t = performance.now();
  const out = await Promise.all(tasks.map((x) => pool.run(x)));
  await new Promise((r) => setTimeout(r, 20));
  h.disable();
  console.log(
    `${label}: ${Math.round(performance.now() - t)} ms total, longest event-loop stall ${Math.round(h.max / 1e6)} ms`,
  );
  return out;
}

const inline = await measure(new ComputePool(db, 0), "inline ");
const pool = new ComputePool(db, 2);
const threaded = await measure(pool, "threads");
await pool.close();
console.log(JSON.stringify(inline) === JSON.stringify(threaded) ? "results identical" : "RESULTS DIFFER");
