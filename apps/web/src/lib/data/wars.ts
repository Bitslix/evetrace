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
  warsDuring,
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
  /** Through which entity the corp is involved: itself, or an alliance it was in. */
  via: WarParty;
  /** When the corp left the alliance it fought this war through, while the war went on. */
  leftAt: number | null;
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
  /** Distinct wars on record: all, declared by or on the corp itself, and through its alliances. */
  record: { total: number; own: number; alliance: number };
  /** Declaration of the oldest war EVETrace has read from ESI; older wars are not on record. */
  recordSince: number | null;
  /** When the worker last read wars from ESI; null = never. */
  syncedAt: number | null;
}

/** Wars of corporations, directly or through the alliances they were members of, per corp. */
function loadIntervals(corpIds: number[], now: number) {
  const memberships = new Map<number, AllianceMembership[]>();
  const direct = new Map<number, Set<number>>();
  if (corpIds.length === 0) return { intervals: new Map<number, WarInterval[]>(), memberships, direct };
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
  for (const corp of corpIds) direct.set(corp, new Set((byEntity.get(corp) ?? []).map((w) => w.warId)));
  for (const corp of corpIds)
    intervals.set(
      corp,
      corpWarIntervals(byEntity.get(corp) ?? [], byEntity, memberships.get(corp) ?? [], now),
    );
  return { intervals, memberships, direct };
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
  const { intervals, memberships, direct } = loadIntervals([corpId], now);
  const mine = intervals.get(corpId) ?? [];
  const periods = warPeriods(mine, now);
  const syncedAt = kv<number>("wars:last-sync")?.value ?? null;
  const recordSince =
    all<{ declared: number }>("select declared from wars order by id limit 1")[0]?.declared ?? null;

  const allIds = new Set(mine.map((w) => w.warId));
  const own = direct.get(corpId) ?? new Set<number>();
  const record = {
    total: allIds.size,
    own: own.size,
    alliance: [...allIds].filter((id) => !own.has(id)).length,
  };
  const empty = { active: [], past: [], periods, record, recordSince, syncedAt };
  if (allIds.size === 0) return empty;

  // The corp's involvement per war: until when it took part (null = still does).
  const until = new Map<number, number | null>();
  for (const w of mine) {
    const prev = until.get(w.warId);
    until.set(w.warId, prev === null || w.end === null ? null : Math.max(prev ?? 0, w.end));
  }
  const activeIds = [...until].filter(([, end]) => end === null).map(([id]) => id);
  const pastIds = [...until]
    .filter((e): e is [number, number] => e[1] !== null)
    .sort((a, b) => b[1] - a[1])
    .slice(0, PAST_LIMIT)
    .map(([id]) => id);
  const ids = [...activeIds, ...pastIds];
  if (ids.length === 0) return empty;

  const rows = all<WarRow>(`select * from wars where id in (${list(ids)})`, ...ids);
  const sides = all<{ war_id: number; entity_id: number; side: Side }>(
    `select war_id, entity_id, side from war_sides where war_id in (${list(ids)})`,
    ...ids,
  );
  const alliances = new Set((memberships.get(corpId) ?? []).map((m) => m.allianceId));
  const names = parties([...new Set([...sides.map((s) => s.entity_id), corpId])]);
  const party = (id: number): WarParty =>
    names.get(id) ?? { id, type: id >= 99_000_000 ? "alliance" : "corporation", name: null, ticker: null };

  const wars: CorpWar[] = [];
  for (const r of rows) {
    const warSides = sides.filter((s) => s.war_id === r.id);
    const via =
      warSides.find((s) => s.entity_id === corpId) ?? warSides.find((s) => alliances.has(s.entity_id));
    if (!via) continue;
    const attacking = via.side === "aggressor";
    const enemies = warSides
      .filter((s) => (attacking ? s.side !== "aggressor" : s.side === "aggressor"))
      .map((s) => party(s.entity_id));
    const end = until.get(r.id) ?? null;
    const warEnd = r.finished && r.finished <= now ? r.finished : null;
    wars.push({
      id: r.id,
      declared: r.declared,
      started: r.started,
      finished: r.finished,
      retracted: r.retracted,
      mutual: Boolean(r.mutual),
      side: via.side,
      via: party(via.entity_id),
      leftAt: end !== null && (warEnd === null || end < warEnd) ? end : null,
      enemies,
      kills: attacking ? r.aggressor_ships : r.defender_ships,
      losses: attacking ? r.defender_ships : r.aggressor_ships,
      iskDestroyed: attacking ? r.aggressor_isk : r.defender_isk,
      iskLost: attacking ? r.defender_isk : r.aggressor_isk,
    });
  }
  const isActive = (w: CorpWar) => until.get(w.id) === null;
  const endOf = (w: CorpWar) => until.get(w.id) ?? 0;
  return {
    active: wars.filter(isActive).sort((a, b) => b.declared - a.declared),
    past: wars.filter((w) => !isActive(w)).sort((a, b) => endOf(b) - endOf(a)),
    periods,
    record,
    recordSince,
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
        wars: warsDuring(
          intervals.get(s.corporation_id) ?? [],
          Math.max(p.start, s.start_date),
          Math.min(p.end, sEnd),
          now,
        ),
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
