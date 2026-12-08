import { ensureEntities } from "../lib/entities";
import { defineJob } from "./types";

/** Replaces cron/populate_alliances.js: make sure every existing alliance id is known. */
export default defineJob({
  type: "sync-alliance-list",
  concurrency: 1,
  schedule: "15 * * * *",
  async run(_payload, { esi, db, log }) {
    const res = await esi.alliances();
    if (!res.ok) {
      if (res.notModified) return log("[sync-alliance-list] unchanged (304)");
      throw new Error(`ESI /alliances/ -> ${res.status} ${res.error ?? ""}`);
    }

    // New alliances are picked up by alliance-sweep (never-fetched rows first).
    const added = ensureEntities(db, "alliance", res.data).length;
    log(`[sync-alliance-list] ${res.data.length} alliances, ${added} new`);
  },
});
