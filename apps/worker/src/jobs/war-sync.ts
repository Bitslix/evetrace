import type { JobContext } from "../context";
import { ensureEntities } from "../lib/entities";
import { kvGet, kvSet } from "../lib/kv";
import { nowSec, sleep } from "../lib/util";
import { parseWar } from "../services/wars";
import { defineJob } from "./types";

/** Wars fetched per run (ESI shares a 3600 / 15 min bucket between wars and killmails). */
const BUDGET = Number(process.env.WAR_SYNC_BUDGET ?? 900);
/** Pause between war requests: ~2.5 requests per second leaves room for the killmail jobs. */
const DELAY_MS = Number(process.env.WAR_SYNC_DELAY_MS ?? 400);
/** Running wars are re-read this often (end date, kills, new allies). */
const REFRESH_RUNNING = 6 * 3600;
/**
 * Oldest war the backfill goes back to. War 600000 was declared in May 2018, when war
 * declarations started to need a War HQ structure; earlier wars were mostly mass wardec spam.
 */
const MIN_WAR_ID = Number(process.env.WAR_BACKFILL_MIN_ID ?? 600_000);

interface Backfill {
  /** Next `max_war_id` to page from; null when the backfill reached MIN_WAR_ID. */
  below: number | null;
}

function storeWar(ctx: JobContext, w: Parameters<typeof parseWar>[0]) {
  const c = ctx.db.$client;
  const { war, sides } = parseWar(w);
  const now = nowSec();
  c.transaction(() => {
    c.prepare(
      `insert into wars (id, declared, started, finished, retracted, mutual, open_for_allies,
                         aggressor_isk, aggressor_ships, defender_isk, defender_ships, fetched_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(id) do update set
         declared = excluded.declared, started = excluded.started, finished = excluded.finished,
         retracted = excluded.retracted, mutual = excluded.mutual, open_for_allies = excluded.open_for_allies,
         aggressor_isk = excluded.aggressor_isk, aggressor_ships = excluded.aggressor_ships,
         defender_isk = excluded.defender_isk, defender_ships = excluded.defender_ships,
         fetched_at = excluded.fetched_at`,
    ).run(
      war.id,
      war.declared,
      war.started,
      war.finished,
      war.retracted,
      war.mutual ? 1 : 0,
      war.openForAllies ? 1 : 0,
      war.aggressorIsk,
      war.aggressorShips,
      war.defenderIsk,
      war.defenderShips,
      now,
    );
    c.prepare("delete from war_sides where war_id = ?").run(war.id);
    const ins = c.prepare("insert into war_sides (war_id, entity_id, entity_type, side) values (?, ?, ?, ?)");
    for (const s of sides) ins.run(war.id, s.entityId, s.entityType, s.side);
  })();
  ensureEntities(
    ctx.db,
    "corporation",
    sides.filter((s) => s.entityType === "corporation").map((s) => s.entityId),
  );
  ensureEntities(
    ctx.db,
    "alliance",
    sides.filter((s) => s.entityType === "alliance").map((s) => s.entityId),
  );
}

/**
 * Wars from ESI. Each run: new wars from the newest id list, then running wars that are due a
 * refresh, then older wars for the backfill (newest first, down to MIN_WAR_ID), within one budget.
 */
export const warSync = defineJob({
  type: "war-sync",
  concurrency: 1,
  schedule: "*/10 * * * *",
  leaseSeconds: 900,
  async run(_p, ctx) {
    const { db, esi, log } = ctx;
    const c = db.$client;
    const now = nowSec();
    const known = c.prepare("select 1 from wars where id = ?");
    let budget = BUDGET;
    let fetched = 0;
    let gone = 0;

    const fetchWars = async (ids: number[], useEtag = false) => {
      for (const id of ids) {
        if (budget <= 0) return;
        budget--;
        const res = await esi.war(id, useEtag);
        if (res.ok) {
          storeWar(ctx, res.data);
          fetched++;
        } else if (res.status === 304) {
          c.prepare("update wars set fetched_at = ? where id = ?").run(nowSec(), id);
        } else if (res.status === 404 || res.status === 422) {
          gone++;
        } else {
          throw new Error(`ESI /wars/${id}/ -> ${res.status} ${res.error ?? ""}`);
        }
        await sleep(DELAY_MS);
      }
    };

    // 1. New wars.
    const newest = await esi.warIds();
    if (!newest.ok) throw new Error(`ESI /wars/ -> ${newest.status} ${newest.error ?? ""}`);
    const fresh = newest.data.filter((id) => !known.get(id));
    await fetchWars(fresh);

    // 2. Running (or not yet started) wars due a refresh.
    const running = (
      c
        .prepare(
          `select id from wars where (finished is null or finished > ?) and fetched_at < ?
           order by fetched_at limit ?`,
        )
        .all(now, now - REFRESH_RUNNING, Math.max(0, budget)) as { id: number }[]
    ).map((r) => r.id);
    await fetchWars(running, true);

    // 3. Backfill, newest first.
    let backfill = kvGet<Backfill>(db, "wars:backfill") ?? {
      below: Math.min(...(newest.data.length ? newest.data : [Number.MAX_SAFE_INTEGER])),
    };
    while (backfill.below !== null && budget > 0) {
      const page = await esi.warIds(backfill.below);
      if (!page.ok) throw new Error(`ESI /wars/?max_war_id -> ${page.status} ${page.error ?? ""}`);
      const ids = page.data.filter((id) => id >= MIN_WAR_ID);
      const todo = ids.filter((id) => !known.get(id));
      await fetchWars(todo);
      if (budget <= 0 && todo.some((id) => !known.get(id))) break; // resume this page next run
      const lowest = Math.min(...page.data);
      backfill = { below: ids.length < page.data.length || page.data.length === 0 ? null : lowest };
      kvSet(db, "wars:backfill", backfill);
    }
    kvSet(db, "wars:last-sync", now);

    const total = (c.prepare("select count(*) n from wars").get() as { n: number }).n;
    log(
      `[war-sync] ${fetched} wars stored (${fresh.length} new, ${running.length} running due), ${gone} gone; ${total} known; backfill ${
        backfill.below === null ? "complete" : `below ${backfill.below}`
      }`,
    );
  },
});
