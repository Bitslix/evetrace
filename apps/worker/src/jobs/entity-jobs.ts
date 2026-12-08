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

/** Corporations fetched per corporation-sweep run, and the part kept for refreshing known ones. */
const CORP_BATCH = 400;
const CORP_REFRESH_SHARE = 100;
/**
 * How old a known corporation may get before it is fetched again. Closed corps (no members, CEO
 * Doomheim) stay closed and NPC corps barely change; half of all known corps are closed, and every
 * corp in a character's employment history becomes known, so refreshing them daily would eat the
 * whole budget.
 */
const CORP_REFRESH = { active: DAY, npc: 7 * DAY, closed: 30 * DAY };

/**
 * Replaces update_corporations.js: never-fetched corps first, with a share of every run kept for
 * known corps that are due again (daily for active ones), so a backlog of new corps cannot stop
 * the refreshes and the refreshes cannot stop the backlog.
 */
export const corporationSweep = defineJob({
  type: "corporation-sweep",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 240,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const t = nowSec();
    const pick = (where: string, limit: number, ...args: number[]) =>
      ids(
        ctx.db.$client
          .prepare(`select id from corporations where ${where} order by last_esi_update limit ?`)
          .all(...args, limit),
      );
    const refresh = pick(
      `last_esi_update < case when is_closed = 1 then ? when is_npc = 1 then ? else ? end`,
      CORP_BATCH,
      t - CORP_REFRESH.closed,
      t - CORP_REFRESH.npc,
      t - CORP_REFRESH.active,
    );
    const fresh = pick("last_esi_update is null", CORP_BATCH - Math.min(refresh.length, CORP_REFRESH_SHARE));
    const due = [...fresh, ...refresh.slice(0, CORP_BATCH - fresh.length)];
    let failed = 0;
    await pEach(
      due,
      12,
      (id) => refreshCorporation(ctx, id),
      (id, e) => {
        failed++;
        if (failed <= 3) ctx.log(`[corporation-sweep] ${id}: ${e instanceof Error ? e.message : e}`);
      },
    );
    if (due.length)
      ctx.log(
        `[corporation-sweep] new=${fresh.length} refreshed=${due.length - fresh.length} failed=${failed}`,
      );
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
