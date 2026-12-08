import { esiReady } from "../lib/gate";
import { nowSec, pEach } from "../lib/util";
import { recalcAlliances, refreshAlliance } from "../services/alliances";
import { recalcCorporations, refreshCorporation } from "../services/corporations";
import { defineJob } from "./types";

const ids = (rows: unknown[]) => (rows as { id: number }[]).map((r) => r.id);
const DAY = 86_400;

export const refreshCorporationJob = defineJob<{ id: number }>({
  type: "refresh-corporation",
  concurrency: 5,
  urgent: true,
  run: ({ id }, ctx) => refreshCorporation(ctx, id),
});

export const refreshAllianceJob = defineJob<{ id: number }>({
  type: "refresh-alliance",
  concurrency: 3,
  urgent: true,
  run: ({ id }, ctx) => refreshAlliance(ctx, id),
});

/** Replaces update_corporations.js: never-fetched corps first, then anything older than a day. */
export const corporationSweep = defineJob({
  type: "corporation-sweep",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 240,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const due = ids(
      ctx.db.$client
        .prepare(
          `select id from corporations where last_esi_update is null or last_esi_update < ?
           order by last_esi_update is not null, last_esi_update limit 150`,
        )
        .all(nowSec() - DAY),
    );
    let failed = 0;
    await pEach(
      due,
      8,
      (id) => refreshCorporation(ctx, id),
      (id, e) => {
        failed++;
        if (failed <= 3) ctx.log(`[corporation-sweep] ${id}: ${e instanceof Error ? e.message : e}`);
      },
    );
    if (due.length) ctx.log(`[corporation-sweep] refreshed=${due.length - failed} failed=${failed}`);
  },
});

/** Replaces update_alliances.js (which did one alliance per 15 s). */
export const allianceSweep = defineJob({
  type: "alliance-sweep",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 240,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const due = ids(
      ctx.db.$client
        .prepare(
          `select id from alliances where last_esi_update is null or last_esi_update < ?
           order by last_esi_update is not null, last_esi_update limit 60`,
        )
        .all(nowSec() - DAY),
    );
    let failed = 0;
    await pEach(
      due,
      4,
      (id) => refreshAlliance(ctx, id),
      () => failed++,
    );
    if (due.length) ctx.log(`[alliance-sweep] refreshed=${due.length - failed} failed=${failed}`);
  },
});

/** Replaces recalculate_corporations.js + recalculate_alliances.js. */
export const recalcAggregates = defineJob({
  type: "recalc-aggregates",
  concurrency: 1,
  schedule: "*/30 * * * * *",
  async run(_p, ctx) {
    const corps = recalcCorporations(ctx);
    const allis = recalcAlliances(ctx);
    if (corps || allis) ctx.log(`[recalc-aggregates] corps=${corps} alliances=${allis}`);
  },
});
