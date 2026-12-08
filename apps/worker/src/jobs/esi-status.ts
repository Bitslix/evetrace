import { kvCache } from "@evetrace/db";
import { defineJob } from "./types";

/** Heartbeat: records TQ status (players, VIP/downtime) for the dashboard and for downtime awareness. */
export default defineJob({
  type: "esi-status",
  concurrency: 1,
  schedule: "* * * * *",
  async run(_payload, { esi, db, log }) {
    const res = await esi.status();
    const value = res.ok
      ? {
          online: true,
          players: res.data.players,
          vip: res.data.vip ?? false,
          checkedAt: new Date().toISOString(),
        }
      : { online: false, players: 0, vip: false, checkedAt: new Date().toISOString() };
    const json = JSON.stringify(value);
    db.insert(kvCache)
      .values({ key: "esi:status", json, updatedAt: new Date() })
      .onConflictDoUpdate({ target: kvCache.key, set: { json, updatedAt: new Date() } })
      .run();
    log(`[esi-status] online=${value.online} players=${value.players}`);
  },
});
