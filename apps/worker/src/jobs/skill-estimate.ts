import { estimateSkillFloor, type PvpStats, type SkillData, skillClosure } from "@evetrace/analysis";
import { kvGet } from "../lib/kv";
import { pMap } from "../lib/util";
import { everefType } from "../services/everef";
import { decodeFit, encodeFit, fittedTypeIds } from "../services/killmails";
import { loadSkillData, sdeBuild } from "../services/skill-estimate";
import { defineJob, JobDeferredError } from "./types";
import { zkillStatsKey } from "./zkill-stats";

/**
 * Killmails that count: all we store for the pilot, newest first, at most this many. Lifetime like
 * zKillboard's ship list below: a skill extractor could have taken SP since, which is rare enough
 * for a floor; a narrow window left long-time pilots with a handful of recent killmails.
 */
const MAX_KILLMAILS = Number(process.env.SKILL_ESTIMATE_MAX_KILLMAILS) || 1000;
/** Parallel ESI killmail fetches for losses whose fit is not stored yet. */
const ESI_PARALLEL = 4;
/** ESI fetches per run; with more missing fits the job puts itself back and continues. */
const ESI_PER_RUN = 100;
/** Rounds of EVE Ref lookups for skills without a rank (prerequisites of prerequisites). */
const EVEREF_ROUNDS = 3;

interface KmRow {
  id: number;
  hash: string;
  time: number;
  is_victim: number;
  ship_type_id: number | null;
  weapon_type_id: number | null;
  victim_fit: string | null;
}

/**
 * On-demand (web, character page): lower bound for a character's skill points from the required
 * skills of the ships, weapons and fitted modules on their killmails, plus the ships zKillboard lists
 * them flying on kills. Not urgent, so it never takes the slots kept for page refreshes; the web
 * enqueues it at priority 60.
 */
export const skillEstimate = defineJob<{ id: number }>({
  type: "skill-estimate",
  concurrency: 2,
  leaseSeconds: 300,
  async run({ id }, ctx) {
    const { db, esi, log } = ctx;
    const c = db.$client;
    if (!c.prepare("select 1 from sde_skill_ranks limit 1").get())
      return log("[skill-estimate] no skill data yet, run sde-import first");

    // A pending killmail backfill brings the latest killmails, a pending zKillboard stats fetch the
    // lifetime ship list: wait for them (exhausted ones don't count).
    const pending = c.prepare("select 1 from jobs where dedupe_key = ? and attempts < max_attempts");
    if (pending.get(`killmail-backfill:character:${id}`))
      throw new JobDeferredError(30_000, `character ${id}: waiting for the killmail backfill`);
    if (pending.get(zkillStatsKey(id)))
      throw new JobDeferredError(30_000, `character ${id}: waiting for the zKillboard stats`);

    const rows = c
      .prepare(
        `select p.killmail_id id, k.hash, p.time, p.is_victim, p.ship_type_id, p.weapon_type_id, k.victim_fit
         from killmail_participants p join killmails k on k.id = p.killmail_id
         where p.character_id = ?
         order by p.time desc, p.killmail_id desc limit ?`,
      )
      .all(id, MAX_KILLMAILS) as KmRow[];

    // Losses stored before fits were recorded: fetch once from ESI and keep the fit on the killmail.
    // In batches, newest first, so one run never holds a slot for long; fetched fits stay stored.
    const setFit = c.prepare("update killmails set victim_fit = ? where id = ?");
    const missing = rows.filter((r) => r.is_victim && r.victim_fit === null);
    await pMap(missing.slice(0, ESI_PER_RUN), ESI_PARALLEL, async (r) => {
      const res = await esi.killmail(r.id, r.hash);
      if (res.ok) r.victim_fit = encodeFit(fittedTypeIds(res.data));
      // Gone or a broken hash: asking again would not help.
      else if (res.status === 404 || res.status === 422) r.victim_fit = "";
      else throw new Error(`ESI killmail ${r.id}: HTTP ${res.status}${res.error ? ` ${res.error}` : ""}`);
      setFit.run(r.victim_fit, r.id);
    });
    if (missing.length > ESI_PER_RUN)
      throw new JobDeferredError(1000, `character ${id}: ${missing.length - ESI_PER_RUN} more fits to fetch`);

    // Evidence: victim ship + fitted modules; attacker ship + weapon (their fit is unknown).
    const types = new Set<number>();
    for (const r of rows) {
      if (r.ship_type_id) types.add(r.ship_type_id);
      if (r.is_victim) for (const t of decodeFit(r.victim_fit)) types.add(t);
      else if (r.weapon_type_id) types.add(r.weapon_type_id);
    }
    // zKillboard's lifetime list of ships flown on kills reaches far past the killmails we store.
    const zkill = kvGet<{ stats: PvpStats | null }>(db, zkillStatsKey(id))?.stats?.ships ?? [];
    const zkillOnly = zkill.filter((s) => !types.has(s.typeId)).map((s) => s.typeId);
    for (const t of zkillOnly) types.add(t);

    const base = loadSkillData(db);
    let data: SkillData = base;
    const own = () => {
      if (data === base) data = { requirements: new Map(base.requirements), ranks: new Map(base.ranks) };
      return data;
    };
    const ids = [...types];
    const inSde = new Set(
      ids.length
        ? (
            c
              .prepare(`select id from sde_types where id in (${ids.map(() => "?").join(",")})`)
              .all(...ids) as {
              id: number;
            }[]
          ).map((r) => r.id)
        : [],
    );
    // Types the SDE no longer has, then skills without a rank: EVE Ref, cached for good.
    const fromRef = new Set<number>();
    const asked = new Set<number>();
    for (const t of ids.filter((t) => !inSde.has(t))) {
      asked.add(t);
      const ref = await everefType(db, t);
      if (ref.missing) continue;
      fromRef.add(t);
      if (ref.skills.length) own().requirements.set(t, ref.skills);
    }
    for (let round = 0; round < EVEREF_ROUNDS; round++) {
      const noRank = [...skillClosure(types, data).keys()].filter((s) => !data.ranks.has(s) && !asked.has(s));
      if (!noRank.length) break;
      for (const s of noRank) {
        asked.add(s);
        const ref = await everefType(db, s);
        if (ref.missing) continue;
        const d = own();
        if (ref.rank) d.ranks.set(s, ref.rank);
        if (ref.skills.length && !d.requirements.has(s)) d.requirements.set(s, ref.skills);
      }
    }

    const floor = estimateSkillFloor(types, data, (t) => inSde.has(t) || fromRef.has(t));
    const times = rows.map((r) => r.time);
    c.prepare(
      `insert into character_skill_estimates (character_id, min_sp, skill_count, killmails_used, zkill_ship_types,
         oldest_killmail_at, newest_killmail_at, top_type_id, unknown_types, sde_build, computed_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, unixepoch())
       on conflict(character_id) do update set min_sp = excluded.min_sp, skill_count = excluded.skill_count,
         killmails_used = excluded.killmails_used, zkill_ship_types = excluded.zkill_ship_types, oldest_killmail_at = excluded.oldest_killmail_at,
         newest_killmail_at = excluded.newest_killmail_at, top_type_id = excluded.top_type_id,
         unknown_types = excluded.unknown_types, sde_build = excluded.sde_build, computed_at = excluded.computed_at`,
    ).run(
      id,
      floor.minSp,
      floor.skillCount,
      rows.length,
      zkillOnly.length,
      times.length ? Math.min(...times) : null,
      times.length ? Math.max(...times) : null,
      floor.topTypeId,
      floor.unknownTypes,
      sdeBuild(db),
    );
  },
});
