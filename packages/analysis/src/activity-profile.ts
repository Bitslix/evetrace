import { estimateTimezone, type TimezoneLabel } from "./activity";

/**
 * Killmail activity profile of a character, corporation or alliance, computed from the database
 * the caller passes in (the web app live, the worker ahead of time for the biggest ones).
 */
export interface ActivityData {
  totals: { kills: number; losses: number; iskDestroyed: number; iskLost: number; solo: number };
  firstAt: number | null;
  lastAt: number | null;
  /** [weekday 0=Mon..6=Sun][hour 0..23] killmail count (kills + losses), UTC. */
  heat: number[][];
  timezone: { label: TimezoneLabel; peakHourUtc: number; confidence: number } | null;
  monthly: { month: string; kills: number; losses: number }[];
  gangSize: { bucket: string; kills: number }[];
  ships: { typeId: number; name: string | null; group: string | null; flown: number; lost: number }[];
  regions: { id: number; name: string | null; count: number }[];
  systems: {
    id: number;
    name: string | null;
    security: number | null;
    region: string | null;
    count: number;
  }[];
  /** Corporation/alliance only: members with the most kills. */
  pilots: { id: number; name: string | null; kills: number }[];
}

export type ActivityKind = "character" | "corporation" | "alliance";

/** Read-only access to the evetrace database: rows of one statement. */
export interface SqlReader {
  all<T>(sql: string, ...params: unknown[]): T[];
}

/** killmail_participants column per entity kind. */
export const ACTIVITY_COLUMN: Record<ActivityKind, string> = {
  character: "character_id",
  corporation: "corporation_id",
  alliance: "alliance_id",
};

/**
 * Corporations and alliances with at least this many killmail participant rows have their
 * profile computed by the worker (it takes seconds) instead of on a page visit.
 */
export const ACTIVITY_PRECOMPUTE_MIN_ROWS = 20_000;

/** kv_cache key of a precomputed profile: { at: unix seconds, data: ActivityData }. */
export const activityProfileKey = (kind: ActivityKind, id: number) => `activity:${kind}:${id}`;

/**
 * For corps/alliances a killmail counts once per side even if many members were on it. Slow for
 * big entities (a large alliance: ~1.7M participant rows, ~5 s cold).
 */
export function buildActivityProfile(db: SqlReader, kind: ActivityKind, id: number): ActivityData {
  const col = ACTIVITY_COLUMN[kind];

  // One row per (killmail, side) for this entity, read once and summed up here. A big alliance
  // has ~90k of them behind 1.7M participant rows; six GROUP BY passes over that cost ~8 s.
  const mine = db.all<{
    is_victim: number;
    time: number;
    total_value: number | null;
    attacker_count: number;
    solar_system_id: number;
  }>(
    `select m.is_victim, k.time, k.total_value, k.attacker_count, k.solar_system_id
     from (select distinct killmail_id, is_victim from killmail_participants where ${col} = ?) m
     join killmails k on k.id = m.killmail_id`,
    id,
  );

  const totals = { kills: 0, losses: 0, iskDestroyed: 0, iskLost: 0, solo: 0 };
  let firstAt: number | null = null;
  let lastAt: number | null = null;
  const heat = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const hours = new Array<number>(24).fill(0);
  const months = new Map<string, { kills: number; losses: number }>();
  const gangs = new Map<string, number>();
  const bySystem = new Map<number, number>();
  for (const r of mine) {
    const kill = r.is_victim === 0;
    if (kill) {
      totals.kills++;
      totals.iskDestroyed += r.total_value ?? 0;
      if (r.attacker_count === 1) totals.solo++;
      const bucket =
        r.attacker_count === 1
          ? "Solo"
          : r.attacker_count <= 5
            ? "2–5"
            : r.attacker_count <= 15
              ? "6–15"
              : r.attacker_count <= 50
                ? "16–50"
                : "50+";
      gangs.set(bucket, (gangs.get(bucket) ?? 0) + 1);
    } else {
      totals.losses++;
      totals.iskLost += r.total_value ?? 0;
    }
    if (firstAt === null || r.time < firstAt) firstAt = r.time;
    if (lastAt === null || r.time > lastAt) lastAt = r.time;
    const d = new Date(r.time * 1000);
    const h = d.getUTCHours();
    const day = heat[(d.getUTCDay() + 6) % 7] as number[];
    day[h] = (day[h] ?? 0) + 1;
    hours[h] = (hours[h] ?? 0) + 1;
    const month = d.toISOString().slice(0, 7);
    const m = months.get(month) ?? { kills: 0, losses: 0 };
    if (kill) m.kills++;
    else m.losses++;
    months.set(month, m);
    bySystem.set(r.solar_system_id, (bySystem.get(r.solar_system_id) ?? 0) + 1);
  }

  const monthly = [...months].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, v]) => ({ month, ...v }));
  const order = ["Solo", "2–5", "6–15", "16–50", "50+"];
  const gangSize = order
    .filter((b) => gangs.has(b))
    .map((bucket) => ({ bucket, kills: gangs.get(bucket) ?? 0 }));

  // Names and regions only for the systems seen (a few thousand at most).
  const known = db.all<{
    id: number;
    name: string | null;
    security: number | null;
    region_id: number | null;
    region: string | null;
  }>(
    `select s.id, s.name, s.security, s.region_id, r.name region
     from sde_systems s left join sde_regions r on r.id = s.region_id
     where s.id in (select value from json_each(?))`,
    JSON.stringify([...bySystem.keys()]),
  );
  const systems = known
    .map((s) => ({
      id: s.id,
      name: s.name,
      security: s.security,
      region: s.region,
      count: bySystem.get(s.id) ?? 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const byRegion = new Map<number, { id: number; name: string | null; count: number }>();
  for (const s of known) {
    // Same as the inner join on sde_regions it replaces: systems without a known region are left out.
    if (s.region_id === null || s.region === null) continue;
    const r = byRegion.get(s.region_id) ?? { id: s.region_id, name: s.region, count: 0 };
    r.count += bySystem.get(s.id) ?? 0;
    byRegion.set(s.region_id, r);
  }
  const regions = [...byRegion.values()].sort((a, b) => b.count - a.count).slice(0, 8);

  const ships = db.all<ActivityData["ships"][number]>(
    `select p.ship_type_id typeId, t.name, g.name "group", sum(p.is_victim = 0) flown, sum(p.is_victim = 1) lost
     from killmail_participants p left join sde_types t on t.id = p.ship_type_id left join sde_groups g on g.id = t.group_id
     where p.${col} = ? and p.ship_type_id is not null and p.ship_type_id != 670
     group by p.ship_type_id order by count(*) desc limit 10`,
    id,
  );

  const pilots =
    kind === "character"
      ? []
      : db.all<ActivityData["pilots"][number]>(
          `select p.character_id id, c.name, count(distinct p.killmail_id) kills
           from killmail_participants p left join characters c on c.id = p.character_id
           where p.${col} = ? and p.is_victim = 0 and p.character_id is not null
           group by p.character_id order by kills desc limit 10`,
          id,
        );

  return {
    totals,
    firstAt,
    lastAt,
    heat,
    timezone: estimateTimezone(hours),
    monthly,
    gangSize,
    ships,
    regions,
    systems,
    pilots,
  };
}
