import "server-only";
import type { PvpStats } from "@evetrace/analysis";
import { all, kv } from "./db";
import { getJobStatus, type RefreshStatus } from "./queue";

export interface RecentKillmail {
  id: number;
  time: number;
  /** The pilot was the victim. */
  isLoss: boolean;
  value: number | null;
  attackers: number;
  solo: boolean;
  /** The pilot's own ship on this killmail (attacker ship for kills, the lost ship for losses). */
  ownShipId: number | null;
  ownShipName: string | null;
  victimShipId: number | null;
  victimShipName: string | null;
  victimId: number | null;
  victimName: string | null;
  victimCorpId: number | null;
  victimCorpTicker: string | null;
  systemName: string | null;
  security: number | null;
  region: string | null;
}

export interface PvpView {
  /** null = zKillboard has no kill or loss for this pilot (only meaningful with fetchedAt). */
  stats: PvpStats | null;
  /** When the worker last fetched zKillboard's stats; null = never yet. */
  fetchedAt: number | null;
  groupNames: Record<number, string>;
  categoryNames: Record<number, string>;
  /** Our own killmails of the last 12 months, newest first; the latest ones if there are none. */
  recent: RecentKillmail[];
  /** recent holds the latest killmails because the last 12 months have none. */
  recentIsOlder: boolean;
  /** The worker's zkill-stats job for this character (idle = none queued). */
  status: RefreshStatus;
}

const YEAR = 365 * 86_400;
const RECENT_LIMIT = 200;

function recentKillmails(id: number, since: number, limit: number): RecentKillmail[] {
  return all<Omit<RecentKillmail, "isLoss" | "solo"> & { isLoss: number; solo: number }>(
    `select k.id, k.time, p.is_victim isLoss, k.total_value value, k.attacker_count attackers, k.is_solo solo,
       p.ship_type_id ownShipId, ot.name ownShipName,
       k.victim_ship_type_id victimShipId, vt.name victimShipName,
       v.character_id victimId, vc.name victimName, v.corporation_id victimCorpId, vco.ticker victimCorpTicker,
       s.name systemName, s.security, r.name region
     from killmail_participants p
     join killmails k on k.id = p.killmail_id
     left join killmail_participants v on v.killmail_id = k.id and v.slot = 0
     left join characters vc on vc.id = v.character_id
     left join corporations vco on vco.id = v.corporation_id
     left join sde_types vt on vt.id = k.victim_ship_type_id
     left join sde_types ot on ot.id = p.ship_type_id
     left join sde_systems s on s.id = k.solar_system_id
     left join sde_regions r on r.id = s.region_id
     where p.character_id = ? and p.time >= ?
     order by p.time desc, k.id desc
     limit ?`,
    id,
    since,
    limit,
  ).map((r) => ({ ...r, isLoss: Boolean(r.isLoss), solo: Boolean(r.solo) }));
}

function names(table: "sde_groups" | "sde_categories", ids: number[]): Record<number, string> {
  if (ids.length === 0) return {};
  const rows = all<{ id: number; name: string }>(
    `select id, name from ${table} where id in (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  return Object.fromEntries(rows.map((r) => [r.id, r.name]));
}

/**
 * Everything the PewPew tab shows: zKillboard's lifetime record (as the worker stored it) and our
 * own killmails of the last 12 months. Read live, never cached: the tab polls with
 * router.refresh() until the worker has fetched the stats.
 */
export function getPvpView(id: number, now = Math.floor(Date.now() / 1000)): PvpView {
  const cached = kv<{ at: number; stats: PvpStats | null }>(`zkill-stats:character:${id}`);
  const stats = cached?.value.stats ?? null;
  let recent = recentKillmails(id, now - YEAR, RECENT_LIMIT);
  const recentIsOlder = recent.length === 0;
  if (recentIsOlder) recent = recentKillmails(id, 0, 20);
  const categories = Object.keys(stats?.labels.alltime ?? {})
    .filter((k) => k.startsWith("cat:"))
    .map((k) => Number(k.slice(4)));
  return {
    stats,
    fetchedAt: cached ? (cached.value.at ?? cached.updatedAt) : null,
    groupNames: names(
      "sde_groups",
      (stats?.groups ?? []).map((g) => g.groupId),
    ),
    categoryNames: names("sde_categories", categories),
    recent,
    recentIsOlder,
    status: getJobStatus("zkill-stats", `zkill-stats:character:${id}`),
  };
}
