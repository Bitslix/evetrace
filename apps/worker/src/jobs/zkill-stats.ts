import { trimZkbStats } from "@evetrace/analysis";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { zkbStats } from "../services/zkill";
import { defineJob } from "./types";

/** kv_cache key of a character's trimmed zKillboard stats (PvpStats, or null = no record). */
export const zkillStatsKey = (id: number) => `zkill-stats:character:${id}`;

/**
 * On-demand: the web app asks for this when a character page is opened, at most once a day per
 * pilot. One zKillboard request gives the lifetime PvP record for the PewPew tab, which our own
 * killmail table (only the latest few hundred per pilot) cannot. Concurrency 1 and the zKillboard
 * host gate keep us at one request per second together with the killmail backfill.
 */
export const zkillStats = defineJob<{ id: number }>({
  type: "zkill-stats",
  concurrency: 1,
  leaseSeconds: 120,
  async run({ id }, ctx) {
    const stats = trimZkbStats(await zkbStats("characterID", id));
    kvSet(ctx.db, zkillStatsKey(id), { at: nowSec(), stats });
    ctx.log(
      `[zkill-stats] ${id}: ${stats ? `${stats.totals.shipsDestroyed} kills / ${stats.totals.shipsLost} losses` : "no record"}`,
    );
  },
});
