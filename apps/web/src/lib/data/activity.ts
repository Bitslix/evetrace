import "server-only";
import { estimateTimezone, type TimezoneLabel } from "@evetrace/analysis";
import { cacheLife, cacheTag } from "next/cache";
import { all, get, type Kind } from "./db";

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

const COLUMN: Record<Kind, string> = {
  character: "character_id",
  corporation: "corporation_id",
  alliance: "alliance_id",
};

/**
 * Killmail-based activity profile. For corps/alliances a killmail counts once per side even
 * if many members were on it.
 */
export async function getActivity(kind: Kind, id: number): Promise<ActivityData> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`${kind}:${id}`, `activity:${kind}:${id}`);
  const col = COLUMN[kind];

  // One row per (killmail, side) for this entity.
  const mine = `select distinct p.killmail_id, p.is_victim, k.time, k.total_value, k.attacker_count, k.solar_system_id
                from killmail_participants p join killmails k on k.id = p.killmail_id
                where p.${col} = ?`;

  const totals = get<ActivityData["totals"] & { firstAt: number | null; lastAt: number | null }>(
    `select coalesce(sum(is_victim = 0), 0) kills, coalesce(sum(is_victim = 1), 0) losses,
            coalesce(sum(case when is_victim = 0 then total_value end), 0) iskDestroyed,
            coalesce(sum(case when is_victim = 1 then total_value end), 0) iskLost,
            coalesce(sum(is_victim = 0 and attacker_count = 1), 0) solo,
            min(time) firstAt, max(time) lastAt
     from (${mine})`,
    id,
  ) ?? { kills: 0, losses: 0, iskDestroyed: 0, iskLost: 0, solo: 0, firstAt: null, lastAt: null };

  const heat = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  const hours = new Array<number>(24).fill(0);
  for (const r of all<{ wd: number; h: number; n: number }>(
    `select cast(strftime('%w', time, 'unixepoch') as int) wd, cast(strftime('%H', time, 'unixepoch') as int) h, count(*) n
     from (${mine}) group by wd, h`,
    id,
  )) {
    const row = heat[(r.wd + 6) % 7] as number[];
    row[r.h] = r.n;
    hours[r.h] = (hours[r.h] ?? 0) + r.n;
  }

  const monthly = all<ActivityData["monthly"][number]>(
    `select strftime('%Y-%m', time, 'unixepoch') month, sum(is_victim = 0) kills, sum(is_victim = 1) losses
     from (${mine}) group by month order by month`,
    id,
  );

  const gangSize = all<ActivityData["gangSize"][number]>(
    `select case when attacker_count = 1 then 'Solo' when attacker_count <= 5 then '2–5'
                 when attacker_count <= 15 then '6–15' when attacker_count <= 50 then '16–50' else '50+' end bucket,
            count(*) kills
     from (${mine}) where is_victim = 0 group by bucket`,
    id,
  );
  const order = ["Solo", "2–5", "6–15", "16–50", "50+"];
  gangSize.sort((a, b) => order.indexOf(a.bucket) - order.indexOf(b.bucket));

  const ships = all<ActivityData["ships"][number]>(
    `select p.ship_type_id typeId, t.name, g.name "group", sum(p.is_victim = 0) flown, sum(p.is_victim = 1) lost
     from killmail_participants p left join sde_types t on t.id = p.ship_type_id left join sde_groups g on g.id = t.group_id
     where p.${col} = ? and p.ship_type_id is not null and p.ship_type_id != 670
     group by p.ship_type_id order by count(*) desc limit 10`,
    id,
  );

  const regions = all<ActivityData["regions"][number]>(
    `select r.id, r.name, count(*) count from (${mine}) m
     join sde_systems s on s.id = m.solar_system_id join sde_regions r on r.id = s.region_id
     group by r.id order by count desc limit 8`,
    id,
  );
  const systems = all<ActivityData["systems"][number]>(
    `select s.id, s.name, s.security, r.name region, count(*) count from (${mine}) m
     join sde_systems s on s.id = m.solar_system_id left join sde_regions r on r.id = s.region_id
     group by s.id order by count desc limit 8`,
    id,
  );

  const pilots =
    kind === "character"
      ? []
      : all<ActivityData["pilots"][number]>(
          `select p.character_id id, c.name, count(distinct p.killmail_id) kills
           from killmail_participants p left join characters c on c.id = p.character_id
           where p.${col} = ? and p.is_victim = 0 and p.character_id is not null
           group by p.character_id order by kills desc limit 10`,
          id,
        );

  const { firstAt, lastAt, ...rest } = totals;
  return {
    totals: rest,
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
