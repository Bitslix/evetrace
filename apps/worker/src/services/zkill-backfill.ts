import type { JobContext } from "../context";
import { HostThrottledError } from "../lib/host-gate";
import { pEach, sleep } from "../lib/util";
import { ingestKillmail } from "./killmails";
import { inlineKillmail, zkbList } from "./zkill";

/**
 * Pull an entity's recent killmails from the zKillboard API (newest first, ~200 per page) and
 * store the ones we do not have yet. Used by the dev seed and by the on-demand backfill job, so
 * "last activity" is known even for pilots the live feed has not seen since the worker started.
 */
export async function pullKillmails(
  ctx: JobContext,
  kind: "characterID" | "corporationID" | "allianceID",
  id: number,
  pages: number,
): Promise<number> {
  let stored = 0;
  for (let page = 1; page <= pages; page++) {
    let list: Awaited<ReturnType<typeof zkbList>>;
    try {
      list = await zkbList(kind, id, page);
    } catch (e) {
      // Rate-limited: let the runner put the job back instead of recording a finished backfill.
      if (e instanceof HostThrottledError) throw e;
      ctx.log(`[killmails] zKillboard: ${e instanceof Error ? e.message : e}`);
      break;
    }
    if (list.length === 0) break;
    const known = new Set(
      (
        ctx.db.$client
          .prepare(`select id from killmails where id in (${list.map(() => "?").join(",")})`)
          .all(...list.map((k) => k.killmail_id)) as { id: number }[]
      ).map((r) => r.id),
    );
    await pEach(
      list.filter((k) => !known.has(k.killmail_id)),
      10,
      async (k) => {
        let km = inlineKillmail(k);
        if (!km) {
          const res = await ctx.esi.killmail(k.killmail_id, k.zkb.hash);
          if (!res.ok) return;
          km = res.data;
        }
        if (ingestKillmail(ctx.db, km, k.zkb).inserted) stored++;
      },
      () => {},
    );
    ctx.log(`[killmails] ${kind}/${id} page ${page}: ${list.length} killmails (${stored} new so far)`);
    if (page < pages) await sleep(1100); // zKillboard etiquette; host-gate also spaces requests
  }
  return stored;
}
