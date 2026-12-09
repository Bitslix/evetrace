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

export type AllianceCorpList = "current" | "joined" | "departed";

export interface AlliancePage {
  info: AllianceInfo;
  /** Sizes of the corporation lists; the lists themselves are paged (getAllianceCorps). */
  counts: Record<AllianceCorpList, number>;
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

  const counts = get<AlliancePage["counts"]>(
    `select (select count(*) from corporations where alliance_id = ?) current,
            count(*) joined, coalesce(sum(end_date is not null), 0) departed
     from corp_alliance_history where alliance_id = ?`,
    id,
    id,
  ) ?? { current: 0, joined: 0, departed: 0 };

  return { info, counts, changes: getChanges("alliance", id) };
}

export const ALLIANCE_CORP_PAGE_SIZE = 100;

/**
 * One page of an alliance's member corporations (current, ever joined, departed). Paged because
 * a big alliance has hundreds of corporations and thousands of history rows, and every row looks
 * up its newest killmail; the page loads the next one when the visitor scrolls near the end.
 */
export async function getAllianceCorps(
  id: number,
  list: AllianceCorpList,
  page: number,
): Promise<MemberCorp[]> {
  "use cache";
  cacheTag(`alliance:${id}`);
  cacheLife("minutes");
  const offset = Math.max(0, page - 1) * ALLIANCE_CORP_PAGE_SIZE;
  const lastActivity = `(select max(time) from killmail_participants where corporation_id = co.id) last_activity`;
  if (list === "current") {
    return all<MemberCorp>(
      `select co.id, co.name, co.ticker, coalesce(co.member_count_esi, co.member_count_tracked) members,
              co.delta_7d, co.avg_sec_status, co.activity, co.is_closed, ${lastActivity},
              (select max(h.start_date) from corp_alliance_history h where h.corporation_id = co.id and h.alliance_id = ?) start_date,
              null end_date
       from corporations co where co.alliance_id = ?
       order by members desc, co.id limit ? offset ?`,
      id,
      id,
      ALLIANCE_CORP_PAGE_SIZE,
      offset,
    );
  }
  const where = list === "departed" ? "and h.end_date is not null" : "";
  const order = list === "departed" ? "h.end_date desc" : "h.start_date desc";
  return all<MemberCorp>(
    `select co.id, co.name, co.ticker, coalesce(co.member_count_esi, co.member_count_tracked) members,
            co.delta_7d, co.avg_sec_status, co.activity, co.is_closed, h.start_date, h.end_date, ${lastActivity}
     from corp_alliance_history h join corporations co on co.id = h.corporation_id
     where h.alliance_id = ? ${where}
     order by ${order}, h.corporation_id, h.record_id limit ? offset ?`,
    id,
    ALLIANCE_CORP_PAGE_SIZE,
    offset,
  );
}
