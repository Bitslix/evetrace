import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { type ChangeEntry, getChanges } from "./characters";
import { all, get } from "./db";

export interface CorporationInfo {
  id: number;
  name: string | null;
  ticker: string | null;
  alliance_id: number | null;
  alli_name: string | null;
  alli_ticker: string | null;
  faction_id: number | null;
  faction_name: string | null;
  ceo_id: number | null;
  ceo_name: string | null;
  creator_id: number | null;
  creator_name: string | null;
  date_founded: number | null;
  tax_rate: number | null;
  war_eligible: number | null;
  url: string | null;
  description: string | null;
  member_count_esi: number | null;
  member_count_tracked: number;
  delta_7d: number;
  delta_30d: number;
  avg_sec_status: number | null;
  activity: number;
  is_npc: number;
  is_closed: number;
  last_esi_update: number | null;
  /** Newest killmail with any member of this corporation on it. */
  last_activity: number | null;
}

export interface AllianceStint {
  alliance_id: number | null;
  name: string | null;
  ticker: string | null;
  start_date: number;
  end_date: number | null;
}

export interface CorporationPage {
  info: CorporationInfo;
  allianceHistory: AllianceStint[];
  changes: ChangeEntry[];
  flow: { joined30: number; left30: number; joined60: number; joined90: number; left90: number };
  /** Sizes of the member lists (tracked characters). */
  counts: { current: number; joined: number; departed: number };
}

export async function getCorporationPage(id: number): Promise<CorporationPage | null> {
  "use cache";
  cacheTag(`corporation:${id}`);

  const info = get<CorporationInfo>(
    `select co.*, a.name alli_name, a.ticker alli_ticker, f.name faction_name,
            ceo.name ceo_name, cr.name creator_name,
            (select max(time) from killmail_participants where corporation_id = co.id) last_activity
     from corporations co
     left join alliances a on a.id = co.alliance_id
     left join sde_factions f on f.id = co.faction_id
     left join characters ceo on ceo.id = co.ceo_id
     left join characters cr on cr.id = co.creator_id
     where co.id = ?`,
    id,
  );
  if (!info?.name) {
    cacheLife("seconds");
    return null;
  }
  if (info.last_esi_update === null) cacheLife("seconds");
  else cacheLife("minutes");

  const allianceHistory = all<AllianceStint>(
    `select h.alliance_id, a.name, a.ticker, h.start_date, h.end_date
     from corp_alliance_history h left join alliances a on a.id = h.alliance_id
     where h.corporation_id = ? order by h.start_date desc, h.record_id desc`,
    id,
  );
  const now = Math.floor(Date.now() / 1000);
  const flow = get<CorporationPage["flow"]>(
    `select sum(start_date >= ?) joined30, sum(end_date >= ?) left30, sum(start_date >= ?) joined60,
            sum(start_date >= ?) joined90, sum(end_date >= ?) left90
     from char_corp_history where corporation_id = ? and (start_date >= ? or end_date >= ?)`,
    now - 30 * 86_400,
    now - 30 * 86_400,
    now - 60 * 86_400,
    now - 90 * 86_400,
    now - 90 * 86_400,
    id,
    now - 90 * 86_400,
    now - 90 * 86_400,
  ) ?? { joined30: 0, left30: 0, joined60: 0, joined90: 0, left90: 0 };

  const counts = get<CorporationPage["counts"]>(
    `select (select count(*) from characters where corporation_id = ? and is_biomassed = 0) current,
            count(*) joined, coalesce(sum(end_date is not null), 0) departed
     from char_corp_history where corporation_id = ?`,
    id,
    id,
  ) ?? { current: 0, joined: 0, departed: 0 };

  return {
    info,
    counts,
    allianceHistory,
    changes: getChanges("corporation", id),
    flow: {
      joined30: flow.joined30 ?? 0,
      left30: flow.left30 ?? 0,
      joined60: flow.joined60 ?? 0,
      joined90: flow.joined90 ?? 0,
      left90: flow.left90 ?? 0,
    },
  };
}

export type MemberListKind = "current" | "joined" | "departed";

export interface MemberRow {
  id: number;
  name: string | null;
  security_status: number | null;
  birthday: number | null;
  start_date: number | null;
  end_date: number | null;
  is_biomassed: number;
  last_killmail_at: number | null;
}

export const MEMBER_PAGE_SIZE = 100;

/** Longest name filter accepted; EVE character names are at most 37 characters. */
export const MEMBER_QUERY_MAX = 40;

/**
 * Port of the old /list/corp/char/{current|joined|departed} fragments. `query` keeps only names
 * containing it (case-insensitive), so a search reaches members beyond the loaded pages.
 */
export async function getCorporationMembers(
  id: number,
  list: MemberListKind,
  page: number,
  query = "",
): Promise<MemberRow[]> {
  "use cache";
  cacheTag(`corporation:${id}`);
  cacheLife("minutes");
  const offset = Math.max(0, page - 1) * MEMBER_PAGE_SIZE;
  const q = query.trim().slice(0, MEMBER_QUERY_MAX);
  // LIKE with % and _ taken literally; SQLite's LIKE ignores ASCII case.
  const nameFilter = q ? `and c.name like ? escape '\\'` : "";
  const nameArgs = q ? [`%${q.replace(/[\\%_]/g, "\\$&")}%`] : [];
  if (list === "current") {
    return all<MemberRow>(
      `select c.id, c.name, c.security_status, c.birthday, c.is_biomassed, c.last_killmail_at,
              (select max(h.start_date) from char_corp_history h where h.character_id = c.id and h.corporation_id = c.corporation_id) start_date,
              null end_date
       from characters c where c.corporation_id = ? and c.is_biomassed = 0 ${nameFilter}
       order by start_date desc nulls last, c.name limit ? offset ?`,
      id,
      ...nameArgs,
      MEMBER_PAGE_SIZE,
      offset,
    );
  }
  const where = list === "departed" ? "and h.end_date is not null" : "";
  const order = list === "departed" ? "h.end_date desc" : "h.start_date desc";
  return all<MemberRow>(
    `select c.id, c.name, c.security_status, c.birthday, c.is_biomassed, c.last_killmail_at, h.start_date, h.end_date
     from char_corp_history h join characters c on c.id = h.character_id
     where h.corporation_id = ? ${where} ${nameFilter} order by ${order} limit ? offset ?`,
    id,
    ...nameArgs,
    MEMBER_PAGE_SIZE,
    offset,
  );
}

export interface RecruitRow {
  character_id: number;
  character_name: string | null;
  birthday: number | null;
  security_status: number | null;
  start_date: number;
  prev_corporation_id: number | null;
  prev_corp_name: string | null;
  prev_corp_ticker: string | null;
  prev_corp_is_npc: number | null;
}

export interface CorporationRecruits {
  /** Joiners in the last 90 days whose character was at most 30 days old at the time. */
  freshJoins90: number;
  latest: RecruitRow[];
}

/** Who this corporation has taken in lately, and how many of them were brand-new characters. */
export async function getCorporationRecruits(id: number): Promise<CorporationRecruits> {
  "use cache";
  cacheTag(`corporation:${id}`);
  cacheLife("minutes");
  const fresh = get<{ n: number }>(
    `select count(*) n from char_corp_history h join characters c on c.id = h.character_id
     where h.corporation_id = ? and h.is_deleted = 0 and h.start_date > unixepoch() - 90 * 86400
       and c.birthday is not null and h.start_date - c.birthday <= 30 * 86400`,
    id,
  );
  const latest = all<RecruitRow>(
    `select h.character_id, c.name character_name, c.birthday, c.security_status, h.start_date,
            p.corporation_id prev_corporation_id, pc.name prev_corp_name, pc.ticker prev_corp_ticker,
            pc.is_npc prev_corp_is_npc
     from char_corp_history h
     left join characters c on c.id = h.character_id
     left join char_corp_history p on p.record_id = (
       select max(record_id) from char_corp_history
       where character_id = h.character_id and record_id < h.record_id and is_deleted = 0)
     left join corporations pc on pc.id = p.corporation_id
     where h.corporation_id = ? and h.is_deleted = 0 and h.start_date <= unixepoch()
     order by h.start_date desc, h.record_id desc limit 10`,
    id,
  );
  return { freshJoins90: fresh?.n ?? 0, latest };
}
