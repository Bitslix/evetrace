import type { JobContext } from "../context";
import { kvSet } from "../lib/kv";
import { chunk, nowSec } from "../lib/util";
import { resolveNames } from "../services/characters";
import { pullKillmails } from "../services/zkill-backfill";
import { defineJob } from "./types";

export type BackfillKind = "character" | "corporation" | "alliance";

const ZKB_KIND = {
  character: "characterID",
  corporation: "corporationID",
  alliance: "allianceID",
} as const;

/**
 * On-demand: the web app asks for this when a dossier is opened, at most once a day per entity
 * (`killmail-backfill:<kind>:<id>` in kv_cache records the last run). One page from zKillboard
 * covers the latest ~200 kills and losses, which is enough to know when someone was last active.
 * Concurrency 1 keeps us within zKillboard's one-request-per-second etiquette.
 */
export const killmailBackfill = defineJob<{ kind: BackfillKind; id: number }>({
  type: "killmail-backfill",
  concurrency: 1,
  leaseSeconds: 180,
  async run({ kind, id }, ctx) {
    const started = nowSec();
    const stored = await pullKillmails(ctx, ZKB_KIND[kind], id, 1);
    await nameNew(ctx, started);
    kvSet(ctx.db, `killmail-backfill:${kind}:${id}`, { at: nowSec(), stored });
  },
});

/**
 * The pulled killmails bring pilots, corps and alliances we did not know. A visitor is looking at
 * them (timeline, co-pilots, opponents): name them now, one call per 1000, instead of leaving them
 * as bare ids until the character sweep's next run. A failure leaves them to that sweep.
 */
export async function nameNew(ctx: JobContext, since: number): Promise<void> {
  const c = ctx.db.$client;
  const unnamed = (table: string) =>
    (
      c.prepare(`select id from ${table} where name is null and created_at >= ? limit 5000`).all(since) as {
        id: number;
      }[]
    ).map((r) => r.id);
  try {
    const ids = [...unnamed("characters"), ...unnamed("corporations"), ...unnamed("alliances")];
    for (const batch of chunk(ids, 1000)) await resolveNames(ctx, batch);
  } catch (e) {
    ctx.log(`[killmail-backfill] names left to the sweep (${e instanceof Error ? e.message : e})`);
  }
}
