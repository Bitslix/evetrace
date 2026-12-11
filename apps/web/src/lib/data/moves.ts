import "server-only";
import { NPC_CORP_MAX_ID } from "@evetrace/shared";
import { cacheLife, cacheTag } from "next/cache";
import {
  isMoveKind,
  MOVE_KINDS,
  MOVE_WINDOWS,
  type MoveKind,
  type MoveWindow,
  VETERAN_SECONDS,
  YOUNG_SECONDS,
} from "../move-kinds";
import { all, get, type Kind, requestRefresh } from "./db";

export { isMoveKind, MOVE_KINDS, MOVE_WINDOWS, type MoveKind, type MoveWindow };

/** Rows per page: the first page renders with the page, the rest stream in on scroll. */
export const MOVE_PAGE = 50;

export interface CorpMoveRow {
  record_id: number;
  character_id: number;
  character_name: string | null;
  security_status: number | null;
  birthday: number | null;
  start_date: number;
  corporation_id: number;
  corp_name: string | null;
  corp_ticker: string | null;
  corp_is_npc: number | null;
  prev_corporation_id: number | null;
  prev_corp_name: string | null;
  prev_corp_ticker: string | null;
}

export interface AllianceMoveRow {
  record_id: number;
  corporation_id: number;
  corp_name: string | null;
  corp_ticker: string | null;
  members: number | null;
  start_date: number;
  alliance_id: number | null;
  alli_name: string | null;
  alli_ticker: string | null;
  prev_alliance_id: number | null;
  prev_alli_name: string | null;
  prev_alli_ticker: string | null;
}

export interface BiomassRow {
  id: number;
  character_id: number;
  character_name: string | null;
  birthday: number | null;
  corps: number;
  detected_at: number;
  corporation_id: number | null;
  corp_name: string | null;
  corp_ticker: string | null;
}

export interface NewCorpRow {
  id: number;
  name: string | null;
  ticker: string | null;
  date_founded: number;
  members: number | null;
  ceo_id: number | null;
  ceo_name: string | null;
  alliance_id: number | null;
  alli_name: string | null;
  alli_ticker: string | null;
}

/** Where a movement list concentrates: the corps or alliances that come up most often. */
export interface Hotspot {
  kind: "corporation" | "alliance";
  id: number;
  name: string | null;
  ticker: string | null;
  n: number;
}

export const HOTSPOT_LIMIT = 6;

export type MoveRows =
  | { kind: "corporations"; rows: CorpMoveRow[] }
  | { kind: "alliances"; rows: AllianceMoveRow[] }
  | { kind: "biomassed"; rows: BiomassRow[] }
  | { kind: "new-corporations"; rows: NewCorpRow[] };

/** One page of a list plus the cursor for the next one (null at the end). */
export type MovePage = MoveRows & { next: string | null };

export interface MoveSummary {
  total: number;
  hotspots: Hotspot[];
  /** Biomassed only: characters at least VETERAN_YEARS old when they were deleted. */
  veterans?: number;
}

/** Filters a list is read with; `playerOnly` and `hideYoung` only apply to corporation changes. */
export interface MoveQuery {
  kind: MoveKind;
  days: MoveWindow;
  playerOnly: boolean;
  /** "Hide new characters": drop pilots younger than YOUNG_DAYS (an unknown birthday stays). */
  hideYoung: boolean;
}

/** Previous stint of the same character (the corporation a pilot came from). */
const PREV_STINT = `left join char_corp_history p on p.record_id = (
         select max(record_id) from char_corp_history
         where character_id = h.character_id and record_id < h.record_id and is_deleted = 0)`;

/**
 * "Player corporations only": a player corporation on at least one side of the move. That drops
 * NPC-to-NPC shuffles (new characters, academy hopping) but keeps a pilot leaving a player corp
 * for an NPC corp, which matters for vetting.
 */
const PLAYER_SIDE = `(h.corporation_id > ${NPC_CORP_MAX_ID} or p.corporation_id > ${NPC_CORP_MAX_ID})`;

/** The pilot is no "Young character" (needs `ch` joined on the character). */
const ESTABLISHED = `(ch.birthday is null or ch.birthday <= unixepoch() - ${YOUNG_SECONDS})`;
const CHARACTER = "left join characters ch on ch.id = h.character_id";

/** ESI logs leaving an alliance as its own record; a corp's first record without one is its founding. */
export const REAL_ALLIANCE_MOVE = `(h.alliance_id is not null or exists (
         select 1 from corp_alliance_history x
         where x.corporation_id = h.corporation_id and x.record_id < h.record_id
           and x.alliance_id is not null and x.is_deleted = 0))`;

/** Biomassed characters' old corporation: the change row, or the last stint before Doomheim. */
const BIOMASS_CORP = `coalesce(cast(e.old_value as integer), (
         select corporation_id from char_corp_history
         where character_id = e.entity_id and corporation_id <> 1000001 and is_deleted = 0
         order by record_id desc limit 1))`;

/** Corporation changes in the window; shared with the home board so tile and list agree. */
export function countCorpMoves(days: number, playerOnly: boolean, hideYoung = false): number {
  return (
    get<{ n: number }>(
      `select count(*) n from char_corp_history h ${playerOnly ? PREV_STINT : ""} ${hideYoung ? CHARACTER : ""}
       where h.is_deleted = 0 and h.start_date > unixepoch() - ? and h.start_date <= unixepoch()
         ${playerOnly ? `and ${PLAYER_SIDE}` : ""}
         ${hideYoung ? `and ${ESTABLISHED}` : ""}`,
      days * 86_400,
    )?.n ?? 0
  );
}

/** Alliance changes in the window, without founding records; shared with the home board. */
export function countAllianceMoves(days: number): number {
  return (
    get<{ n: number }>(
      `select count(*) n from corp_alliance_history h
       where h.is_deleted = 0 and h.start_date > unixepoch() - ? and h.start_date <= unixepoch()
         and ${REAL_ALLIANCE_MOVE}`,
      days * 86_400,
    )?.n ?? 0
  );
}

/** Exact count and hotspots for a whole window. */
export async function getMoveSummary({ kind, days, playerOnly, hideYoung }: MoveQuery): Promise<MoveSummary> {
  "use cache";
  cacheLife("minutes");
  cacheTag("moves");
  const span = days * 86_400;

  if (kind === "corporations") {
    return {
      total: countCorpMoves(days, playerOnly, hideYoung),
      // Academies and starter corps would top this every time, so destinations are player corps only.
      hotspots: all<Hotspot>(
        `select 'corporation' kind, co.id, co.name, co.ticker, count(*) n
         from char_corp_history h join corporations co on co.id = h.corporation_id
         ${hideYoung ? CHARACTER : ""}
         where h.is_deleted = 0 and h.start_date > unixepoch() - ? and h.start_date <= unixepoch()
           and co.is_npc = 0 ${hideYoung ? `and ${ESTABLISHED}` : ""}
         group by co.id order by n desc, co.name limit ${HOTSPOT_LIMIT}`,
        span,
      ),
    };
  }
  if (kind === "alliances") {
    return {
      total: countAllianceMoves(days),
      hotspots: all<Hotspot>(
        `select 'alliance' kind, a.id, a.name, a.ticker, count(*) n
         from corp_alliance_history h join alliances a on a.id = h.alliance_id
         where h.is_deleted = 0 and h.start_date > unixepoch() - ? and h.start_date <= unixepoch()
         group by a.id order by n desc, a.name limit ${HOTSPOT_LIMIT}`,
        span,
      ),
    };
  }
  if (kind === "biomassed") {
    return {
      total:
        get<{ n: number }>(
          `select count(*) n from entity_changes e where e.field = 'biomassed' and e.detected_at > unixepoch() - ?`,
          span,
        )?.n ?? 0,
      veterans:
        get<{ n: number }>(
          `select count(*) n from entity_changes e left join characters c on c.id = e.entity_id
           where e.field = 'biomassed' and e.detected_at > unixepoch() - ?
             and e.detected_at - coalesce(c.birthday, (select min(start_date) from char_corp_history
                                   where character_id = e.entity_id and is_deleted = 0)) >= ?`,
          span,
          VETERAN_SECONDS,
        )?.n ?? 0,
      hotspots: all<Hotspot>(
        `select 'corporation' kind, co.id, co.name, co.ticker, count(*) n
         from entity_changes e join corporations co on co.id = ${BIOMASS_CORP}
         where e.field = 'biomassed' and e.detected_at > unixepoch() - ?
         group by co.id order by n desc, co.name limit ${HOTSPOT_LIMIT}`,
        span,
      ),
    };
  }
  return {
    total:
      get<{ n: number }>(
        `select count(*) n from corporations co where co.is_npc = 0 and co.date_founded > unixepoch() - ?`,
        span,
      )?.n ?? 0,
    hotspots: all<Hotspot>(
      `select 'alliance' kind, a.id, a.name, a.ticker, count(*) n
       from corporations co join alliances a on a.id = co.alliance_id
       where co.is_npc = 0 and co.date_founded > unixepoch() - ?
       group by a.id order by n desc, a.name limit ${HOTSPOT_LIMIT}`,
      span,
    ),
  };
}

/** Cursor: the sort key of the last row shown, "time.id[.id]". */
function parseCursor(cursor: string | null): number[] | null {
  if (!cursor) return null;
  const parts = cursor.split(".").map(Number);
  return parts.length >= 2 && parts.length <= 3 && parts.every(Number.isSafeInteger) ? parts : null;
}

function page<R>(rows: R[], key: (r: R) => number[]): { rows: R[]; next: string | null } {
  const more = rows.length > MOVE_PAGE;
  const shown = more ? rows.slice(0, MOVE_PAGE) : rows;
  const last = shown.at(-1);
  return { rows: shown, next: more && last ? key(last).join(".") : null };
}

/**
 * One page of a list, newest first, after `cursor`. Keyset paging, so rows that arrive while
 * someone scrolls never shift or repeat what they already have.
 */
export async function getMovePage(
  { kind, days, playerOnly, hideYoung }: MoveQuery,
  cursor: string | null,
): Promise<MovePage> {
  "use cache";
  cacheLife("minutes");
  cacheTag("moves");
  const span = days * 86_400;
  const at = parseCursor(cursor);
  const take = MOVE_PAGE + 1;

  if (kind === "corporations") {
    const rows = all<CorpMoveRow>(
      `select h.record_id, h.character_id, ch.name character_name, ch.security_status, ch.birthday,
              h.start_date, h.corporation_id, co.name corp_name, co.ticker corp_ticker, co.is_npc corp_is_npc,
              p.corporation_id prev_corporation_id, pc.name prev_corp_name, pc.ticker prev_corp_ticker
       from char_corp_history h
       left join characters ch on ch.id = h.character_id
       left join corporations co on co.id = h.corporation_id
       ${PREV_STINT}
       left join corporations pc on pc.id = p.corporation_id
       where h.is_deleted = 0 and h.start_date > unixepoch() - ? and h.start_date <= unixepoch()
         ${playerOnly ? `and ${PLAYER_SIDE}` : ""}
         ${hideYoung ? `and ${ESTABLISHED}` : ""}
         ${at ? "and (h.start_date, h.record_id) < (?, ?)" : ""}
       order by h.start_date desc, h.record_id desc limit ${take}`,
      span,
      ...(at ? at.slice(0, 2) : []),
    );
    return { kind, ...page(rows, (r) => [r.start_date, r.record_id]) };
  }

  if (kind === "alliances") {
    const rows = all<AllianceMoveRow>(
      `select h.record_id, h.corporation_id, co.name corp_name, co.ticker corp_ticker,
              coalesce(co.member_count_esi, co.member_count_tracked) members, h.start_date,
              h.alliance_id, a.name alli_name, a.ticker alli_ticker,
              p.alliance_id prev_alliance_id, pa.name prev_alli_name, pa.ticker prev_alli_ticker
       from corp_alliance_history h
       left join corporations co on co.id = h.corporation_id
       left join alliances a on a.id = h.alliance_id
       -- "from" is the last real alliance, skipping the record ESI writes for leaving one.
       left join corp_alliance_history p on p.corporation_id = h.corporation_id and p.record_id = (
         select max(record_id) from corp_alliance_history
         where corporation_id = h.corporation_id and record_id < h.record_id and is_deleted = 0
           and alliance_id is not null)
       left join alliances pa on pa.id = p.alliance_id
       where h.is_deleted = 0 and h.start_date > unixepoch() - ? and h.start_date <= unixepoch()
         and ${REAL_ALLIANCE_MOVE}
         ${at?.length === 3 ? "and (h.start_date, h.corporation_id, h.record_id) < (?, ?, ?)" : ""}
       order by h.start_date desc, h.corporation_id desc, h.record_id desc limit ${take}`,
      span,
      ...(at?.length === 3 ? at : []),
    );
    return { kind, ...page(rows, (r) => [r.start_date, r.corporation_id, r.record_id]) };
  }

  if (kind === "biomassed") {
    const rows = all<BiomassRow>(
      // ESI answers 404 for deleted characters, so the birthday falls back to the first corp join
      // (the starter corporation, set at creation) and sec status is gone for good.
      `select e.id, e.entity_id character_id, c.name character_name,
              coalesce(c.birthday, (select min(start_date) from char_corp_history
                                    where character_id = e.entity_id and is_deleted = 0)) birthday,
              (select count(*) from char_corp_history
               where character_id = e.entity_id and is_deleted = 0 and corporation_id <> 1000001) corps,
              e.detected_at, co.id corporation_id, co.name corp_name, co.ticker corp_ticker
       from entity_changes e
       left join characters c on c.id = e.entity_id
       left join corporations co on co.id = ${BIOMASS_CORP}
       where e.field = 'biomassed' and e.detected_at > unixepoch() - ?
         ${at ? "and (e.detected_at, e.id) < (?, ?)" : ""}
       order by e.detected_at desc, e.id desc limit ${take}`,
      span,
      ...(at ? at.slice(0, 2) : []),
    );
    return { kind, ...page(rows, (r) => [r.detected_at, r.id]) };
  }

  const rows = all<NewCorpRow>(
    `select co.id, co.name, co.ticker, co.date_founded,
            coalesce(co.member_count_esi, co.member_count_tracked) members,
            co.ceo_id, ceo.name ceo_name, co.alliance_id, a.name alli_name, a.ticker alli_ticker
     from corporations co
     left join characters ceo on ceo.id = co.ceo_id
     left join alliances a on a.id = co.alliance_id
     where co.is_npc = 0 and co.date_founded > unixepoch() - ?
       ${at ? "and (co.date_founded, co.id) < (?, ?)" : ""}
     order by co.date_founded desc, co.id desc limit ${take}`,
    span,
    ...(at ? at.slice(0, 2) : []),
  );
  return { kind, ...page(rows, (r) => [r.date_founded, r.id]) };
}

const REFRESH_CAP = 60;

/**
 * Rows the worker only knows by id or name: queue an ESI refresh so the next visit is complete.
 * Called outside the cache, since it writes jobs.
 */
export function refreshIncomplete(list: MoveRows, hotspots: Hotspot[] = []): void {
  const out = new Map<string, [Kind, number]>();
  const add = (kind: Kind, id: number | null, known: unknown) => {
    if (id && (known === null || known === undefined) && out.size < REFRESH_CAP)
      out.set(`${kind}:${id}`, [kind, id]);
  };
  for (const h of hotspots) add(h.kind, h.id, h.ticker);
  if (list.kind === "corporations") {
    for (const r of list.rows) {
      add("character", r.character_id, r.birthday);
      add("corporation", r.corporation_id, r.corp_ticker);
      add("corporation", r.prev_corporation_id, r.prev_corp_ticker);
    }
  } else if (list.kind === "biomassed") {
    // Deleted characters 404 on ESI; only their old corporation can still be completed.
    for (const r of list.rows) add("corporation", r.corporation_id, r.corp_ticker);
  } else if (list.kind === "alliances") {
    for (const r of list.rows) {
      add("corporation", r.corporation_id, r.corp_ticker);
      add("alliance", r.alliance_id, r.alli_ticker);
      add("alliance", r.prev_alliance_id, r.prev_alli_ticker);
    }
  } else {
    for (const r of list.rows) add("character", r.ceo_id, r.ceo_name);
  }
  for (const [kind, id] of out.values()) requestRefresh(kind, id);
}

/** Parse ?days=&npc=&young= into a query, with each list's own default window. */
export function moveQuery(
  kind: MoveKind,
  params: {
    days?: string | string[] | null;
    npc?: string | string[] | null;
    young?: string | string[] | null;
  },
): MoveQuery {
  const asked = Number(params.days);
  const days = (MOVE_WINDOWS as readonly number[]).includes(asked)
    ? (asked as MoveWindow)
    : kind === "corporations"
      ? 1
      : 7;
  return {
    kind,
    days,
    playerOnly: params.npc !== "1",
    hideYoung: kind === "corporations" && params.young === "0",
  };
}
