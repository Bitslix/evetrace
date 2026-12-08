import { defineJob } from "./types";

/**
 * Keeps planner statistics fresh (`PRAGMA optimize` only re-analyses tables whose contents
 * changed a lot) and folds the WAL back into the main file so it does not grow unbounded.
 */
export const dbMaintenance = defineJob({
  type: "db-maintenance",
  concurrency: 1,
  schedule: "50 3 * * *",
  leaseSeconds: 1800,
  async run(_p, { db, log }) {
    const t = Date.now();
    db.$client.pragma("analysis_limit = 1000");
    db.$client.pragma("optimize");
    const [ckpt] = db.$client.pragma("wal_checkpoint(TRUNCATE)") as {
      busy: number;
      log: number;
      checkpointed: number;
    }[];
    log(
      `[db-maintenance] optimize + checkpoint in ${Date.now() - t} ms (wal pages ${ckpt?.log ?? "?"}, busy ${ckpt?.busy ?? "?"})`,
    );
  },
});
