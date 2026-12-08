import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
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
    const stored = await pullKillmails(ctx, ZKB_KIND[kind], id, 1);
    kvSet(ctx.db, `killmail-backfill:${kind}:${id}`, { at: nowSec(), stored });
  },
});
