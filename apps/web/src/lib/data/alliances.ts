import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { type ChangeEntry, getChanges } from "./characters";
import { all, get } from "./db";

export interface AllianceInfo {
  id: number;
  name: string | null;
  ticker: string | null;
  executor_corp_id: number | null;
  executor_name: string | null;
  creator_id: number | null;
  creator_name: string | null;
  creator_corp_id: number | null;
  creator_corp_name: string | null;
  date_founded: number | null;
  faction_id: number | null;
  faction_name: string | null;
  member_count: number;
  corp_count: number;
  delta_7d: number;
  delta_30d: number;
  avg_sec_status: number | null;
  is_closed: number;
  last_esi_update: number | null;
  /** Newest killmail with any member of this alliance on it. */
  last_activity: number | null;
}

export interface MemberCorp {
  id: number;
  name: string | null;
  ticker: string | null;
  members: number | null;
  delta_7d: number;
  avg_sec_status: number | null;
  activity: number;
  is_closed: number;
  start_date: number | null;
  end_date: number | null;
  last_activity: number | null;
}

export interface AlliancePage {
  info: AllianceInfo;
  corps: MemberCorp[];
  joined: MemberCorp[];
  departed: MemberCorp[];
  changes: ChangeEntry[];
}

export async function getAlliancePage(id: number): Promise<AlliancePage | null> {
  "use cache";
  cacheTag(`alliance:${id}`);

  const info = get<AllianceInfo>(
    `select a.*, ex.name executor_name, cr.name creator_name, cc.name creator_corp_name, f.name faction_name,
            (select max(time) from killmail_participants where alliance_id = a.id) last_activity
     from alliances a
     left join corporations ex on ex.id = a.executor_corp_id
     left join characters cr on cr.id = a.creator_id
     left join corporations cc on cc.id = a.creator_corp_id
     left join sde_factions f on f.id = a.faction_id
     where a.id = ?`,
    id,
  );
  if (!info?.name) {
    cacheLife("seconds");
    return null;
  }
  if (info.last_esi_update === null) cacheLife("seconds");
  else cacheLife("minutes");

  const corps = all<MemberCorp>(
    `select co.id, co.name, co.ticker, coalesce(co.member_count_esi, co.member_count_tracked) members,
            co.delta_7d, co.avg_sec_status, co.activity, co.is_closed,
            (select max(time) from killmail_participants where corporation_id = co.id) last_activity,
            (select max(h.start_date) from corp_alliance_history h where h.corporation_id = co.id and h.alliance_id = ?) start_date,
            null end_date
     from corporations co where co.alliance_id = ? order by members desc`,
    id,
    id,
  );
  const history = (where: string, order: string) =>
    all<MemberCorp>(
      `select co.id, co.name, co.ticker, coalesce(co.member_count_esi, co.member_count_tracked) members,
              co.delta_7d, co.avg_sec_status, co.activity, co.is_closed, h.start_date, h.end_date,
              (select max(time) from killmail_participants where corporation_id = co.id) last_activity
       from corp_alliance_history h join corporations co on co.id = h.corporation_id
       where h.alliance_id = ? ${where} order by ${order} limit 200`,
      id,
    );

  return {
    info,
    corps,
    joined: history("", "h.start_date desc"),
    departed: history("and h.end_date is not null", "h.end_date desc"),
    changes: getChanges("alliance", id),
  };
}
