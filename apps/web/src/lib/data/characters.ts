import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { all, get } from "./db";

export interface CharacterInfo {
  id: number;
  name: string | null;
  corporation_id: number | null;
  corp_name: string | null;
  corp_ticker: string | null;
  corp_is_npc: number | null;
  alliance_id: number | null;
  alli_name: string | null;
  alli_ticker: string | null;
  faction_id: number | null;
  faction_name: string | null;
  birthday: number | null;
  gender: string | null;
  security_status: number | null;
  title: string | null;
  is_biomassed: number;
  biomassed_at: number | null;
  last_employment_change: number | null;
  last_killmail_at: number | null;
  /** Latest killmail proving omega (ship / weapon / module beyond the alpha skill limits). */
  omega_seen_at: number | null;
  omega_killmail_id: number | null;
  omega_type_id: number | null;
  omega_type_name: string | null;
  omega_skill_name: string | null;
  omega_skill_level: number | null;
  last_esi_update: number | null;
  last_affiliation_check: number | null;
  history_stale: number;
}

export interface HistoryStint {
  record_id: number;
  corporation_id: number;
  corp_name: string | null;
  corp_ticker: string | null;
  is_npc: number;
  is_closed: number;
  start_date: number;
  end_date: number | null;
  /** Alliances the corp belonged to during this stint. */
  alliances: { id: number; name: string | null }[];
}

export interface ChangeEntry {
  id: number;
  field: string;
  old_value: string | null;
  new_value: string | null;
  old_name: string | null;
  new_name: string | null;
  detected_at: number;
}

export interface CharacterPage {
  info: CharacterInfo;
  history: HistoryStint[];
  changes: ChangeEntry[];
  totals: { kills: number; losses: number; isk_destroyed: number; isk_lost: number };
  secHistory: { recorded_at: number; value: number }[];
  /**
   * The worker is still filling this character in: its ESI details, its history, or the name of
   * its corp, alliance or a corp of its history (new corps are fetched within about a minute).
   */
  filling: boolean;
}

/**
 * Everything the character page needs. Unknown/unfilled characters are cached only briefly
 * so the page picks up the worker's result quickly.
 */
export async function getCharacterPage(id: number): Promise<CharacterPage | null> {
  "use cache";
  cacheTag(`character:${id}`);

  const info = get<CharacterInfo>(
    `select c.*, co.name corp_name, co.ticker corp_ticker, co.is_npc corp_is_npc,
            a.name alli_name, a.ticker alli_ticker, f.name faction_name,
            ot.name omega_type_name, os.name omega_skill_name, o.level omega_skill_level
     from characters c
     left join corporations co on co.id = c.corporation_id
     left join alliances a on a.id = c.alliance_id
     left join sde_factions f on f.id = c.faction_id
     left join sde_types ot on ot.id = c.omega_type_id
     left join sde_omega_types o on o.type_id = c.omega_type_id
     left join sde_types os on os.id = o.skill_id
     where c.id = ?`,
    id,
  );
  if (!info?.name) {
    cacheLife("seconds");
    return null;
  }
  const history = all<Omit<HistoryStint, "alliances"> & { alliances: string }>(
    `select h.record_id, h.corporation_id, co.name corp_name, co.ticker corp_ticker,
            coalesce(co.is_npc, 0) is_npc, coalesce(co.is_closed, 0) is_closed, h.start_date, h.end_date,
            (select json_group_array(json_object('id', cah.alliance_id, 'name', al.name))
               from corp_alliance_history cah left join alliances al on al.id = cah.alliance_id
              where cah.corporation_id = h.corporation_id and cah.alliance_id is not null
                and cah.start_date < coalesce(h.end_date, unixepoch())
                and coalesce(cah.end_date, unixepoch()) > h.start_date) alliances
     from char_corp_history h left join corporations co on co.id = h.corporation_id
     where h.character_id = ? order by h.record_id desc`,
    id,
  ).map((h) => {
    // A corp can leave and rejoin the same alliance during one stint – list each alliance once.
    const seen = new Set<number>();
    const alliances = (JSON.parse(h.alliances) as HistoryStint["alliances"]).filter(
      (a) => !seen.has(a.id) && seen.add(a.id),
    );
    return { ...h, alliances };
  });

  const filling =
    info.last_esi_update === null ||
    Boolean(info.history_stale) ||
    (info.corporation_id != null && !info.corp_name) ||
    (info.alliance_id != null && !info.alli_name) ||
    history.some((h) => !h.corp_name || h.alliances.some((a) => !a.name));
  // Not filled in yet: keep the cache short so the page picks up the worker's result quickly.
  if (filling) cacheLife("seconds");
  else cacheLife("minutes");

  const totals =
    get<CharacterPage["totals"]>(
      `select coalesce(sum(kills), 0) kills, coalesce(sum(losses), 0) losses,
              coalesce(sum(isk_destroyed), 0) isk_destroyed, coalesce(sum(isk_lost), 0) isk_lost
       from activity_monthly where character_id = ?`,
      id,
    ) ?? emptyTotals;

  const secHistory = all<{ recorded_at: number; value: number }>(
    `select recorded_at, value from sec_status_snapshots where character_id = ? order by recorded_at`,
    id,
  );

  return { info, history, changes: getChanges("character", id), totals, secHistory, filling };
}

const emptyTotals = { kills: 0, losses: 0, isk_destroyed: 0, isk_lost: 0 };

/** Change-log rows with ids of corps/alliances resolved to names. */
export function getChanges(
  kind: "character" | "corporation" | "alliance",
  id: number,
  limit = 100,
): ChangeEntry[] {
  return all<ChangeEntry>(
    `select e.id, e.field, e.old_value, e.new_value, e.detected_at,
            case when e.field in ('corporation', 'executor_corp_id', 'biomassed') then (select name from corporations where id = e.old_value)
                 when e.field in ('alliance', 'alliance_id') then (select name from alliances where id = e.old_value)
                 when e.field = 'ceo_id' then (select name from characters where id = e.old_value)
                 when e.field in ('faction', 'faction_id') then (select name from sde_factions where id = e.old_value) end old_name,
            case when e.field in ('corporation', 'executor_corp_id', 'biomassed') then (select name from corporations where id = e.new_value)
                 when e.field in ('alliance', 'alliance_id') then (select name from alliances where id = e.new_value)
                 when e.field = 'ceo_id' then (select name from characters where id = e.new_value)
                 when e.field in ('faction', 'faction_id') then (select name from sde_factions where id = e.new_value) end new_name
     from entity_changes e where e.entity_type = ? and e.entity_id = ?
     order by e.detected_at desc, e.id desc limit ?`,
    kind,
    id,
    limit,
  );
}
