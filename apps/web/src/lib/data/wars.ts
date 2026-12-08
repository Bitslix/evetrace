import "server-only";
import {
  type AllianceMembership,
  corpWarIntervals,
  type DodgeStint,
  type WarDodging,
  type WarInterval,
  type WarPeriod,
  warDodging,
  warPeriods,
} from "@evetrace/analysis";
import { cacheLife, cacheTag } from "next/cache";
import { all, kv } from "./db";

const list = (ids: readonly unknown[]) => ids.map(() => "?").join(",");
const nowSec = () => Math.floor(Date.now() / 1000);

type Side = "aggressor" | "defender" | "ally";

interface WarRow {
  id: number;
  declared: number;
  started: number | null;
  finished: number | null;
  retracted: number | null;
  mutual: number;
  aggressor_isk: number;
  aggressor_ships: number;
  defender_isk: number;
  defender_ships: number;
}

export interface WarParty {
  id: number;
  type: "corporation" | "alliance";
  name: string | null;
  ticker: string | null;
}

/** One war from a corporation's point of view. */
export interface CorpWar {
  id: number;
  declared: number;
  started: number | null;
  /** null while running; may lie in the future when the end is already scheduled. */
  finished: number | null;
  retracted: number | null;
  mutual: boolean;
  /** The corp's side; "ally" fights with the defender. */
  side: Side;
  /** Through which entity the corp is involved: itself, or its alliance. */
  via: WarParty;
  enemies: WarParty[];
  /** Ships and ISK the corp's side destroyed / lost. */
  kills: number;
  losses: number;
  iskDestroyed: number;
  iskLost: number;
}

export interface CorpWars {
  /** Running wars and wars declared but not started yet. */
  active: CorpWar[];
  /** Finished wars, newest first (at most PAST_LIMIT). */
  past: CorpWar[];
  /** All war time over the corp's history (own and alliance wars), merged for the charts. */
  periods: WarPeriod[];
  /** When the worker last read wars from ESI; null = never. */
  syncedAt: number | null;
}

/** Wars of corporations, directly or through the alliances they were members of, per corp. */
function loadIntervals(corpIds: number[], now: number) {
  const memberships = new Map<number, AllianceMembership[]>();
  if (corpIds.length === 0) return { intervals: new Map<number, WarInterval[]>(), memberships };
  for (const m of all<{ corp: number; alliance_id: number; start: number; end: number | null }>(
    `select corporation_id corp, alliance_id, start_date start, end_date "end" from corp_alliance_history
     where corporation_id in (${list(corpIds)}) and alliance_id is not null and is_deleted = 0`,
    ...corpIds,
  )) {
    const arr = memberships.get(m.corp) ?? [];
    arr.push({ allianceId: m.alliance_id, start: m.start, end: m.end });
    memberships.set(m.corp, arr);
  }
  // Corps the worker has not refreshed yet have no alliance history: fall back to the current
  // alliance, counted from the end of the last known membership (or the founding date).
  for (const c of all<{ id: number; alliance_id: number; date_founded: number | null }>(
    `select id, alliance_id, date_founded from corporations
     where id in (${list(corpIds)}) and alliance_id is not null`,
    ...corpIds,
  )) {
    const arr = memberships.get(c.id) ?? [];
    if (arr.some((m) => m.end === null)) continue;
    const lastEnd = Math.max(0, ...arr.map((m) => m.end ?? 0));
    arr.push({ allianceId: c.alliance_id, start: Math.max(lastEnd, c.date_founded ?? 0), end: null });
    memberships.set(c.id, arr);
  }
  const alliances = [...new Set([...memberships.values()].flat().map((m) => m.allianceId))];
  const entities = [...corpIds, ...alliances];
  const byEntity = new Map<number, WarInterval[]>();
  for (const r of all<{ entity_id: number; id: number; declared: number; finished: number | null }>(
    `select s.entity_id, w.id, w.declared, w.finished from war_sides s join wars w on w.id = s.war_id
     where s.entity_id in (${list(entities)})`,
    ...entities,
  )) {
    const arr = byEntity.get(r.entity_id) ?? [];
    arr.push({ warId: r.id, start: r.declared, end: r.finished && r.finished <= now ? r.finished : null });
    byEntity.set(r.entity_id, arr);
  }
  const intervals = new Map<number, WarInterval[]>();
  for (const corp of corpIds)
    intervals.set(
      corp,
      corpWarIntervals(byEntity.get(corp) ?? [], byEntity, memberships.get(corp) ?? [], now),
    );
  return { intervals, memberships };
}

function parties(ids: number[]): Map<number, WarParty> {
  const out = new Map<number, WarParty>();
  if (ids.length === 0) return out;
  for (const r of all<{ id: number; type: WarParty["type"]; name: string | null; ticker: string | null }>(
    `select id, 'corporation' type, name, ticker from corporations where id in (${list(ids)})
     union all select id, 'alliance', name, ticker from alliances where id in (${list(ids)})`,
    ...ids,
    ...ids,
  ))
    out.set(r.id, r);
  return out;
}

/** Finished wars listed on the wars tab. */
const PAST_LIMIT = 30;

/** Wars of one corporation: what is running now, what ended before, and all war time for charts. */
export async function getCorpWars(corpId: number): Promise<CorpWars> {
  "use cache";
  cacheTag(`corporation:${corpId}`);
  cacheLife("minutes");

  const now = nowSec();
  const { intervals, memberships } = loadIntervals([corpId], now);
  const periods = warPeriods(intervals.get(corpId) ?? [], now);
  const syncedAt = kv<number>("wars:last-sync")?.value ?? null;

  // Wars that touch the corp now or lately: its own, and its current alliance's while a member.
  const current = (memberships.get(corpId) ?? []).find((m) => m.end === null)?.allianceId ?? null;
  const involved = current ? [corpId, current] : [corpId];
  const rows = all<WarRow & { entity_id: number; side: Side }>(
    `select w.*, s.entity_id, s.side from war_sides s join wars w on w.id = s.war_id
     where s.entity_id in (${list(involved)}) and (w.finished is null or w.finished > ?)
     union all
     select * from (select w.*, s.entity_id, s.side from war_sides s join wars w on w.id = s.war_id
       where s.entity_id in (${list(involved)}) and w.finished <= ? order by w.finished desc limit ${PAST_LIMIT + 1})`,
    ...involved,
    now,
    ...involved,
    now,
  );
  if (rows.length === 0) return { active: [], past: [], periods, syncedAt };

  const ids = [...new Set(rows.map((r) => r.id))];
  const sides = all<{ war_id: number; entity_id: number; side: Side }>(
    `select war_id, entity_id, side from war_sides where war_id in (${list(ids)})`,
    ...ids,
  );
  const names = parties([...new Set([...sides.map((s) => s.entity_id), ...involved])]);
  const party = (id: number): WarParty =>
    names.get(id) ?? { id, type: id >= 99_000_000 ? "alliance" : "corporation", name: null, ticker: null };

  const seen = new Set<number>();
  const wars: CorpWar[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const mine = r.side === "aggressor" ? "aggressor" : "defender";
    const enemies = sides
      .filter(
        (s) => s.war_id === r.id && (mine === "aggressor" ? s.side !== "aggressor" : s.side === "aggressor"),
      )
      .map((s) => party(s.entity_id));
    const attacking = mine === "aggressor";
    wars.push({
      id: r.id,
      declared: r.declared,
      started: r.started,
      finished: r.finished,
      retracted: r.retracted,
      mutual: Boolean(r.mutual),
      side: r.side,
      via: party(r.entity_id),
      enemies,
      kills: attacking ? r.aggressor_ships : r.defender_ships,
      losses: attacking ? r.defender_ships : r.aggressor_ships,
      iskDestroyed: attacking ? r.aggressor_isk : r.defender_isk,
      iskLost: attacking ? r.defender_isk : r.aggressor_isk,
    });
  }
  const isActive = (w: CorpWar) => w.finished === null || w.finished > now;
  return {
    active: wars.filter(isActive).sort((a, b) => b.declared - a.declared),
    past: wars
      .filter((w) => !isActive(w))
      .sort((a, b) => (b.finished ?? 0) - (a.finished ?? 0))
      .slice(0, PAST_LIMIT),
    periods,
    syncedAt,
  };
}

export interface CharacterWarSpan {
  corporationId: number;
  start: number;
  end: number;
  ongoing: boolean;
  wars: number;
}

export interface CharacterWars {
  /** War time of the corps the character was in, clipped to the character's stints. */
  spans: CharacterWarSpan[];
  dodging: WarDodging;
}

/** War time during a character's corp stints, and whether they tend to leave when war comes. */
export async function getCharacterWars(
  id: number,
  stints: { corporation_id: number; start_date: number; end_date: number | null; is_npc: number }[],
): Promise<CharacterWars> {
  "use cache";
  cacheTag(`character:${id}`);
  cacheLife("minutes");

  const now = nowSec();
  const player = stints.filter((s) => !s.is_npc);
  const corpIds = [...new Set(player.map((s) => s.corporation_id))];
  const { intervals } = loadIntervals(corpIds, now);
  const periodsByCorp = new Map(corpIds.map((c) => [c, warPeriods(intervals.get(c) ?? [], now)]));

  const spans: CharacterWarSpan[] = [];
  for (const s of player) {
    const sEnd = s.end_date ?? now;
    for (const p of periodsByCorp.get(s.corporation_id) ?? []) {
      if (p.start >= sEnd || p.end <= s.start_date) continue;
      spans.push({
        corporationId: s.corporation_id,
        start: Math.max(p.start, s.start_date),
        end: Math.min(p.end, sEnd),
        ongoing: p.ongoing && s.end_date === null,
        wars: p.warIds.length,
      });
    }
  }
  const dodgeStints: DodgeStint[] = stints.map((s) => ({
    corporationId: s.corporation_id,
    start: s.start_date,
    end: s.end_date,
    npc: Boolean(s.is_npc),
  }));
  return { spans, dodging: warDodging(dodgeStints, periodsByCorp, now) };
}
