import "server-only";
import { corpHopper, type HopperVerdict } from "@evetrace/analysis";
import { NPC_CORP_MAX_ID } from "@evetrace/shared";
import { cacheLife, cacheTag } from "next/cache";
import { all, get, kv } from "./db";
import { countAllianceMoves, countCorpMoves, REAL_ALLIANCE_MOVE } from "./moves";

export interface ToplistRow {
  id: number;
  name: string | null;
  ticker: string | null;
  members: number | null;
  corps?: number;
  delta: number | null;
  sec: number | null;
}

export async function getToplists() {
  "use cache";
  cacheLife("minutes");
  cacheTag("toplists");
  const t = kv<{ generatedAt: string; lists: Record<string, ToplistRow[]> }>("toplists");
  return t?.value ?? { generatedAt: null, lists: {} as Record<string, ToplistRow[]> };
}

export interface Stats {
  generatedAt: string;
  characters: number;
  charactersNamed: number;
  charactersBiomassed: number;
  charactersInAlliances: number;
  charactersInFactionWarfare: number;
  historyPending: number;
  corporations: number;
  playerCorporations: number;
  npcCorporations: number;
  closedCorporations: number;
  alliedCorporations: number;
  activeCorporations: number;
  alliances: number;
  populatedAlliances: number;
  killmails: number;
  killmailParticipants: number;
  historyRows: number;
  changesLast24h: number;
  avgPlayerCorpMembers: number | null;
  largestCorporation?: { id: number; name: string | null; members: number | null };
  largestAlliance?: { id: number; name: string | null; members: number | null };
}

export async function getStats(): Promise<Stats | null> {
  "use cache";
  cacheLife("minutes");
  return kv<Stats>("stats:summary")?.value ?? null;
}

export interface EsiStatus {
  online: boolean;
  players: number;
  vip: boolean;
  checkedAt: string;
}

export interface RecentChange {
  id: number;
  entity_type: "character" | "corporation" | "alliance";
  entity_id: number;
  entity_name: string | null;
  field: string;
  old_value: string | null;
  new_value: string | null;
  old_name: string | null;
  new_name: string | null;
  detected_at: number;
}

export async function getDashboard() {
  "use cache";
  // Short lifetime: the home page pulls these every 30 s while it is open (components/home/live.tsx).
  cacheLife({ stale: 30, revalidate: 30, expire: 3600 });

  const n = (sql: string) => get<{ n: number }>(sql)?.n ?? 0;
  const counts = {
    chars: n(`select count(*) n from characters`),
    corps: n(`select count(*) n from corporations`),
    allis: n(`select count(*) n from alliances`),
    killmails: n(`select count(*) n from killmails`),
    changes24h: n(`select count(*) n from entity_changes where detected_at > unixepoch() - 86400`),
    queue: n(`select count(*) n from jobs`),
  };
  const status = kv<EsiStatus>("esi:status")?.value ?? null;

  // Most interesting changes first: corp moves and biomasses of characters, then corp/alliance changes.
  const recent = all<RecentChange>(
    `select e.id, e.entity_type, e.entity_id, e.field, e.old_value, e.new_value, e.detected_at,
            coalesce(c.name, co.name, a.name) entity_name,
            case when e.field in ('corporation', 'biomassed', 'executor_corp_id') then (select name from corporations where id = e.old_value)
                 when e.field in ('alliance', 'alliance_id') then (select name from alliances where id = e.old_value) end old_name,
            case when e.field in ('corporation', 'biomassed', 'executor_corp_id') then (select name from corporations where id = e.new_value)
                 when e.field in ('alliance', 'alliance_id') then (select name from alliances where id = e.new_value) end new_name
     from entity_changes e
     left join characters c on e.entity_type = 'character' and c.id = e.entity_id
     left join corporations co on e.entity_type = 'corporation' and co.id = e.entity_id
     left join alliances a on e.entity_type = 'alliance' and a.id = e.entity_id
     where e.field in ('corporation', 'alliance', 'biomassed', 'name', 'ticker', 'ceo_id', 'alliance_id', 'executor_corp_id')
     order by e.detected_at desc, e.id desc limit 30`,
  );

  return { counts, status, recent };
}

export interface BoardMove {
  record_id: number;
  character_id: number;
  character_name: string | null;
  start_date: number;
  corporation_id: number;
  corp_name: string | null;
  corp_ticker: string | null;
  corp_is_npc: number | null;
  prev_corporation_id: number | null;
  prev_corp_name: string | null;
  prev_corp_ticker: string | null;
}

/** A character just created: its first record, in a starter (NPC) corporation. */
export interface NewPilot {
  record_id: number;
  character_id: number;
  character_name: string | null;
  start_date: number;
  corporation_id: number;
  corp_name: string | null;
  corp_ticker: string | null;
}

/**
 * A new character's first record: no earlier stint, straight into an NPC corp. That is a character
 * being created, not a move, so the board leaves it out and lists it under "New pilots" instead.
 */
const FIRST_STINT = (h: string) => `${h}.corporation_id <= ${NPC_CORP_MAX_ID} and not exists (
         select 1 from char_corp_history x
         where x.character_id = ${h}.character_id and x.record_id < ${h}.record_id and x.is_deleted = 0)`;

export interface BoardAllianceMove {
  record_id: number;
  corporation_id: number;
  corp_name: string | null;
  corp_ticker: string | null;
  alliance_id: number | null;
  alli_name: string | null;
  alli_ticker: string | null;
  /** The alliance left, when alliance_id is null. */
  prev_alliance_id: number | null;
  prev_alli_name: string | null;
  prev_alli_ticker: string | null;
  start_date: number;
}

export interface BoardMover {
  security_status: number | null;
  birthday: number | null;
  last_killmail_at: number | null;
  kills: number;
  losses: number;
  corps: number;
  /** Corp-hopper verdict from the full player-corp history (see packages/analysis/src/hopper.ts). */
  hopper: HopperVerdict | null;
}

/** Everything the home board shows beyond the dashboard counts: who moved where, and how often. */
export async function getBoard() {
  "use cache";
  // Short lifetime: the home page pulls these every 30 s while it is open (components/home/live.tsx).
  cacheLife({ stale: 30, revalidate: 30, expire: 3600 });

  // Latest joins taken straight from employment histories: they exist even when the worker has not
  // seen the move happen live, so the board is never empty on a fresh crawl.
  const moves = all<BoardMove>(
    `select h.record_id, h.character_id, ch.name character_name, h.start_date,
            h.corporation_id, co.name corp_name, co.ticker corp_ticker, co.is_npc corp_is_npc,
            p.corporation_id prev_corporation_id, pc.name prev_corp_name, pc.ticker prev_corp_ticker
     from (select * from char_corp_history h0
           where is_deleted = 0 and start_date <= unixepoch() and not (${FIRST_STINT("h0")})
           order by start_date desc limit 40) h
     join characters ch on ch.id = h.character_id
     left join corporations co on co.id = h.corporation_id
     left join char_corp_history p on p.record_id = (
       select max(record_id) from char_corp_history
       where character_id = h.character_id and record_id < h.record_id and is_deleted = 0)
     left join corporations pc on pc.id = p.corporation_id
     where ch.name is not null
     order by h.start_date desc, h.record_id desc
     limit 24`,
  );

  const newPilots = all<NewPilot>(
    `select h.record_id, h.character_id, ch.name character_name, h.start_date,
            h.corporation_id, co.name corp_name, co.ticker corp_ticker
     from (select * from char_corp_history h0
           where is_deleted = 0 and start_date <= unixepoch() and ${FIRST_STINT("h0")}
           order by start_date desc limit 20) h
     join characters ch on ch.id = h.character_id
     left join corporations co on co.id = h.corporation_id
     where ch.name is not null
     order by h.start_date desc, h.record_id desc
     limit 10`,
  );

  // Corporations joining (or leaving) alliances, newest first. A new corp's first record has no
  // alliance: that is its founding, not leaving one, so it only counts after a real alliance stint.
  const allianceMoves = all<BoardAllianceMove>(
    `select h.record_id, h.corporation_id, co.name corp_name, co.ticker corp_ticker,
            h.alliance_id, a.name alli_name, a.ticker alli_ticker, h.start_date,
            pa.id prev_alliance_id, pa.name prev_alli_name, pa.ticker prev_alli_ticker
     from (select h.* from corp_alliance_history h
           where h.is_deleted = 0 and h.start_date <= unixepoch() and ${REAL_ALLIANCE_MOVE}
           order by h.start_date desc limit 16) h
     left join corporations co on co.id = h.corporation_id
     left join alliances a on a.id = h.alliance_id
     left join alliances pa on h.alliance_id is null and pa.id = (
       select x.alliance_id from corp_alliance_history x
       where x.corporation_id = h.corporation_id and x.record_id < h.record_id and x.is_deleted = 0
       order by x.record_id desc limit 1)
     where co.name is not null
     order by h.start_date desc`,
  );

  const n = (sql: string) => get<{ n: number }>(sql)?.n ?? 0;
  const figures = {
    // Same definitions as the /moves lists the tiles open.
    corpMoves24h: countCorpMoves(1, true),
    allianceMoves7d: countAllianceMoves(7),
    biomassed7d: n(
      `select count(*) n from entity_changes
       where detected_at > unixepoch() - 7 * 86400 and field = 'biomassed'`,
    ),
    newCorps7d: n(
      `select count(*) n from corporations
       where date_founded > unixepoch() - 7 * 86400 and is_npc = 0`,
    ),
  };

  // The pilot shown in the hero: the newest move into a player corporation.
  const pick = moves.find((m) => !m.corp_is_npc) ?? moves[0] ?? null;
  const facts = pick
    ? (get<Omit<BoardMover, "hopper">>(
        `select c.security_status, c.birthday, c.last_killmail_at,
                (select count(*) from killmail_participants where character_id = c.id and is_victim = 0) kills,
                (select count(*) from killmail_participants where character_id = c.id and is_victim = 1) losses,
                (select count(distinct corporation_id) from char_corp_history
                  where character_id = c.id and is_deleted = 0) corps
         from characters c where c.id = ?`,
        pick.character_id,
      ) ?? null)
    : null;
  const mover: BoardMover | null =
    pick && facts
      ? {
          ...facts,
          hopper: corpHopper(
            all<{ corp: number; start: number; end: number | null; npc: number }>(
              `select h.corporation_id corp, h.start_date start, h.end_date "end", coalesce(co.is_npc, 0) npc
               from char_corp_history h left join corporations co on co.id = h.corporation_id
               where h.character_id = ? and h.is_deleted = 0`,
              pick.character_id,
            ).map((r) => ({ corporationId: r.corp, start: r.start, end: r.end, npc: Boolean(r.npc) })),
            Math.floor(Date.now() / 1000),
          ),
        }
      : null;

  return { moves, newPilots, allianceMoves, figures, pick, mover };
}
