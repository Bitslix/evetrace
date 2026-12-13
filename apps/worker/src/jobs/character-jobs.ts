import type { EsiAffiliation } from "@evetrace/esi";
import type { JobContext } from "../context";
import { esiReady } from "../lib/gate";
import { chunk, nowSec, pEach } from "../lib/util";
import { refreshAlliance } from "../services/alliances";
import { applyAffiliations, refreshCharacter, resolveNames, syncCorpHistory } from "../services/characters";
import { refreshCorporation } from "../services/corporations";
import { defineJob } from "./types";

const ids = (rows: unknown[]) => (rows as { id: number }[]).map((r) => r.id);

/** On-demand: full refresh of one character (web "unknown id" / seed). */
export const refreshCharacterJob = defineJob<{ id: number }>({
  type: "refresh-character",
  concurrency: 10,
  urgent: true,
  async run({ id }, ctx) {
    await refreshCharacter(ctx, id);
    await syncCorpHistory(ctx, id);
    await fillAffiliations(ctx, id);
  },
});

/**
 * A visitor is waiting for this character: fetch its corp and alliance now when they are new
 * (the sweeps would reach them only within the next minute) and name every corp of its history
 * in one call. A failure here leaves the rest to the sweeps instead of failing the character.
 */
async function fillAffiliations(ctx: JobContext, id: number): Promise<void> {
  const c = ctx.db.$client;
  const unfetched = (table: "corporations" | "alliances", x: number | null | undefined): x is number =>
    x != null && c.prepare(`select 1 from ${table} where id = ? and last_esi_update is null`).get(x) != null;
  try {
    const char = c.prepare(`select corporation_id, alliance_id from characters where id = ?`).get(id) as
      | { corporation_id: number | null; alliance_id: number | null }
      | undefined;
    if (unfetched("corporations", char?.corporation_id)) await refreshCorporation(ctx, char.corporation_id);
    if (unfetched("alliances", char?.alliance_id)) await refreshAlliance(ctx, char.alliance_id);
    const unnamed = ids(
      c
        .prepare(
          `select distinct h.corporation_id id from char_corp_history h
           join corporations co on co.id = h.corporation_id
           where h.character_id = ? and co.name is null`,
        )
        .all(id),
    );
    await resolveNames(ctx, unnamed);
  } catch (e) {
    ctx.log(
      `[refresh-character] ${id}: corp details left to the sweeps (${e instanceof Error ? e.message : e})`,
    );
  }
}

/**
 * Names first (cheap, 1000 per call) for freshly discovered entities, then detailed
 * GET /characters/{id} for new characters and for those not refreshed in 30 days.
 * Replaces update_names.js, update_characters.js and update_characters_full.js.
 */
export const characterSweep = defineJob({
  type: "character-sweep",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 240,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const c = ctx.db.$client;
    const unnamed = [
      ...ids(c.prepare(`select id from characters where name is null limit 3000`).all()),
      ...ids(c.prepare(`select id from corporations where name is null limit 1000`).all()),
      ...ids(c.prepare(`select id from alliances where name is null limit 1000`).all()),
    ];
    let named = 0;
    for (const batch of chunk(unnamed, 1000)) named += await resolveNames(ctx, batch);

    const due = ids(
      c
        .prepare(
          `select id from characters
           where last_esi_update is null or (last_esi_update < ? and is_biomassed = 0)
           order by last_esi_update is not null, priority_tier, last_esi_update limit 300`,
        )
        .all(nowSec() - 30 * 86_400),
    );
    let failed = 0;
    await pEach(
      due,
      20,
      (id) => refreshCharacter(ctx, id),
      () => failed++,
    );
    if (named || due.length)
      ctx.log(`[character-sweep] names=${named} refreshed=${due.length - failed} failed=${failed}`);
  },
});

/** Histories synced per history-sweep run, and the part of them kept for tiers 1–3. */
const HISTORY_BATCH = 300;
const HISTORY_BACKLOG = 60;

/**
 * Replaces update_characters_history.js: pull corp history for characters flagged stale.
 * Hot movers (tier 0) go first, but a share of every run goes to the other tiers: during a busy
 * day there are always more hot movers than one run takes, and without that share biomassed and
 * quiet characters would never get their history.
 */
export const historySweep = defineJob({
  type: "history-sweep",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 240,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const stale = (where: string, limit: number) =>
      ids(
        ctx.db.$client
          .prepare(
            `select id from characters where history_stale = 1 and name is not null ${where}
             order by priority_tier, last_affiliation_check desc limit ?`,
          )
          .all(limit),
      );
    // Hot movers take what the backlog share leaves; whatever they do not need goes to the backlog.
    const hot = stale("and priority_tier = 0", HISTORY_BATCH - HISTORY_BACKLOG);
    const due = [...hot, ...stale("and priority_tier > 0", HISTORY_BATCH - hot.length)];
    let failed = 0;
    await pEach(
      due,
      15,
      (id) => syncCorpHistory(ctx, id),
      () => failed++,
    );
    if (due.length) ctx.log(`[history-sweep] synced=${due.length - failed} failed=${failed}`);
  },
});

/**
 * ESI rejects a whole affiliation batch (404) when one id no longer exists. Bisect until the bad
 * id is isolated; that one gets a full refresh (which marks deleted characters) and is skipped.
 */
async function fetchAffiliations(ctx: JobContext, batch: number[], depth = 0): Promise<EsiAffiliation[]> {
  const res = await ctx.esi.affiliation(batch);
  if (res.ok) return res.data;
  if (res.status !== 404 || depth > 12) throw new Error(`ESI affiliation: ${res.status} ${res.error ?? ""}`);
  if (batch.length === 1) {
    const id = batch[0] as number;
    ctx.db.$client.prepare(`update characters set last_affiliation_check = ? where id = ?`).run(nowSec(), id);
    ctx.queue.enqueue("refresh-character", { id }, { dedupeKey: `refresh-character:${id}`, priority: 90 });
    return [];
  }
  const mid = Math.ceil(batch.length / 2);
  return [
    ...(await fetchAffiliations(ctx, batch.slice(0, mid), depth + 1)),
    ...(await fetchAffiliations(ctx, batch.slice(mid), depth + 1)),
  ];
}

/** Re-check intervals per priority tier (seconds): hot, active, normal, dormant. */
const TIER_INTERVAL = [3600, 6 * 3600, 24 * 3600, 7 * 86_400];

/**
 * Replaces update_characters_by_affiliation_5yr.js + the Redis feeder:
 * POST /characters/affiliation in batches of 1000, prioritised by tier and age of the last check.
 */
export const affiliationSweep = defineJob({
  type: "affiliation-sweep",
  concurrency: 1,
  schedule: "*/20 * * * * *",
  leaseSeconds: 120,
  async run(_p, ctx) {
    if (!esiReady(ctx)) return;
    const t = nowSec();
    const due = ids(
      ctx.db.$client
        .prepare(
          `select id from characters
           where is_biomassed = 0 and (last_affiliation_check is null
             or last_affiliation_check < ? - (case priority_tier when 0 then ? when 1 then ? when 2 then ? else ? end))
           order by last_affiliation_check is not null, priority_tier, last_affiliation_check limit 5000`,
        )
        .all(t, ...TIER_INTERVAL),
    );
    let moved = 0;
    let biomassed = 0;
    for (const batch of chunk(due, 1000)) {
      const data = await fetchAffiliations(ctx, batch);
      const r = applyAffiliations(ctx, data);
      moved += r.moved;
      biomassed += r.biomassed;
    }
    if (due.length)
      ctx.log(`[affiliation-sweep] checked=${due.length} moved=${moved} biomassed=${biomassed}`);
  },
});
