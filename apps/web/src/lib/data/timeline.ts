import "server-only";
import type { PvpMonth } from "@evetrace/analysis";
import { cacheLife, cacheTag } from "next/cache";
import { all, get } from "./db";

export interface TimelineSegment {
  id: number;
  name: string | null;
  ticker: string | null;
  start: number;
  /** null = ongoing */
  end: number | null;
  npc?: boolean;
}

export interface TimelinePoint {
  t: number;
  value: number;
}

export interface CharacterTimeline {
  birthday: number | null;
  corps: TimelineSegment[];
  alliances: TimelineSegment[];
  /** Point events: renames, biomass. */
  events: { t: number; kind: "name" | "biomassed" | "bazaar"; label: string }[];
  sec: TimelinePoint[];
  /** Killmails per month (unix seconds of the month start). */
  kills: { t: number; kills: number; losses: number }[];
}

/** Swimlane data for the character timeline: corps → alliances → events → sec status → activity. */
/**
 * `killsAt`: when the worker last pulled this pilot's killmails from zKillboard. It is part of the
 * cache key, so a finished pull shows at once instead of after the cache's few minutes.
 */
export async function getCharacterTimeline(id: number, _killsAt = 0): Promise<CharacterTimeline> {
  "use cache";
  cacheTag(`character:${id}`);

  const birthday =
    get<{ birthday: number | null }>(`select birthday from characters where id = ?`, id)?.birthday ?? null;

  const corps = all<Omit<TimelineSegment, "npc"> & { npc: number }>(
    `select h.corporation_id id, co.name, co.ticker, h.start_date start, h.end_date "end", coalesce(co.is_npc, 0) npc
     from char_corp_history h left join corporations co on co.id = h.corporation_id
     where h.character_id = ? order by h.record_id`,
    id,
  ).map((c) => ({ ...c, npc: Boolean(c.npc) }));

  // Alliance membership of each corp, clipped to the time the character was in it.
  const corpIds = [...new Set(corps.map((c) => c.id))];
  const allianceStints = corpIds.length
    ? all<{
        corporation_id: number;
        id: number;
        name: string | null;
        ticker: string | null;
        start: number;
        end: number | null;
      }>(
        `select h.corporation_id, h.alliance_id id, a.name, a.ticker, h.start_date start, h.end_date "end"
         from corp_alliance_history h left join alliances a on a.id = h.alliance_id
         where h.alliance_id is not null and h.corporation_id in (${corpIds.map(() => "?").join(",")})`,
        ...corpIds,
      )
    : [];
  allianceStints.sort((a, b) => a.start - b.start);
  const alliances: TimelineSegment[] = [];
  for (const c of corps) {
    const cEnd = c.end ?? Number.POSITIVE_INFINITY;
    for (const a of allianceStints) {
      if (a.corporation_id !== c.id) continue;
      const aEnd = a.end ?? Number.POSITIVE_INFINITY;
      const start = Math.max(c.start, a.start);
      const end = Math.min(cEnd, aEnd);
      if (end <= start) continue;
      const prev = alliances[alliances.length - 1];
      // Merge consecutive pieces of the same alliance (corp hop inside one alliance).
      if (prev && prev.id === a.id && prev.end !== null && Math.abs(prev.end - start) < 3600) {
        prev.end = Number.isFinite(end) ? end : null;
        continue;
      }
      alliances.push({
        id: a.id,
        name: a.name,
        ticker: a.ticker,
        start,
        end: Number.isFinite(end) ? end : null,
      });
    }
  }
  alliances.sort((a, b) => a.start - b.start);

  const events = all<{ t: number; field: string; old_value: string | null; new_value: string | null }>(
    `select detected_at t, field, old_value, new_value from entity_changes
     where entity_type = 'character' and entity_id = ? and field in ('name', 'biomassed') order by detected_at`,
    id,
  ).map((e) =>
    e.field === "name"
      ? { t: e.t, kind: "name" as const, label: `Renamed: ${e.old_value ?? "?"} → ${e.new_value ?? "?"}` }
      : { t: e.t, kind: "biomassed" as const, label: "Biomassed" },
  ) as CharacterTimeline["events"];
  for (const l of all<{ t: number; sold: number }>(
    `select created_at t, sold from bazaar_listings where character_id = ? and kind = 'wts'`,
    id,
  ))
    events.push({
      t: l.t,
      kind: "bazaar",
      label: `Sale thread in the Character Bazaar${l.sold ? ", marked sold" : ""} (indication only)`,
    });
  events.sort((a, b) => a.t - b.t);

  const sec = all<TimelinePoint>(
    `select recorded_at t, value from sec_status_snapshots where character_id = ? order by recorded_at`,
    id,
  );

  const kills = all<{ t: number; kills: number; losses: number }>(
    `select cast(strftime('%s', strftime('%Y-%m-01', time, 'unixepoch')) as int) t,
            sum(is_victim = 0) kills, sum(is_victim = 1) losses
     from killmail_participants where character_id = ? group by t order by t`,
    id,
  );

  // The worker fills a freshly discovered character within seconds; don't keep the empty shell for minutes.
  if (birthday === null || corps.length === 0) cacheLife("seconds");
  else cacheLife("minutes");
  return { birthday, corps, alliances, events, sec, kills };
}

/**
 * Killmails per month for the timeline: our own table holds only what the live feed saw and the
 * latest ~200 from zKillboard, while zKillboard's monthly totals cover the whole career. Each month
 * takes the larger count of the two (the current month can be ahead in our own table).
 */
export function withLifetimeKills(kills: CharacterTimeline["kills"], months: PvpMonth[] | undefined) {
  if (!months?.length) return kills;
  const byMonth = new Map(kills.map((k) => [k.t, { ...k }]));
  for (const m of months) {
    const [y, mo] = m.month.split("-").map(Number) as [number, number];
    const t = Date.UTC(y, mo - 1, 1) / 1000;
    const k = byMonth.get(t) ?? { t, kills: 0, losses: 0 };
    k.kills = Math.max(k.kills, m.shipsDestroyed);
    k.losses = Math.max(k.losses, m.shipsLost);
    byMonth.set(t, k);
  }
  return [...byMonth.values()].sort((a, b) => a.t - b.t);
}
