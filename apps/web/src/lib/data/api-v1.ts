import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { all, get } from "./db";

/**
 * Port of www/controllers/api.js – the public JSON API with its exact response shapes,
 * so existing tools (zkillboard, scripts, spreadsheets) keep working.
 */
export const PAGE_SIZE = 500;

/** MySQL `date_format(x, "%Y/%m/%d %H:%i")` equivalent, done in SQL. */
const fmt = (col: string) => `strftime('%Y/%m/%d %H:%M', ${col}, 'unixepoch')`;

interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
  has_next: boolean;
  has_previous: boolean;
}

function pagination(page: number, total: number): Pagination {
  const pages = Math.ceil(total / PAGE_SIZE);
  return { page, limit: PAGE_SIZE, total, pages, has_next: page < pages, has_previous: page > 1 };
}

export type ApiV1Type = "character" | "corplist" | "allilist" | "corpdeparted" | "corpjoined";

/** Returns the JSON body, `null` for 404 and `{}` for unknown types (old behaviour). */
export async function apiV1(type: string, id: number, page: number): Promise<object | null> {
  "use cache";
  cacheLife("minutes");
  const offset = (page - 1) * PAGE_SIZE;

  switch (type) {
    case "character": {
      cacheTag(`character:${id}`);
      const info = all(
        `select id character_id, coalesce(corporation_id, 0) corporation_id, coalesce(alliance_id, 0) alliance_id,
                coalesce(faction_id, 0) faction_id, name, security_status sec_status
         from characters where id = ? and name is not null limit 1`,
        id,
      );
      if (info.length === 0) return null;
      const history = all(
        `select record_id, corporation_id, ${fmt("start_date")} start_date, ${fmt("end_date")} end_date
         from char_corp_history where character_id = ? order by record_id`,
        id,
      );
      return { info, history };
    }
    case "corplist":
    case "corpdeparted":
    case "corpjoined": {
      cacheTag(`corporation:${id}`);
      const info = all(
        `select id corporation_id, name, coalesce(member_count_esi, member_count_tracked) memberCount
         from corporations where is_npc = 0 and id = ? and name is not null limit 1`,
        id,
      );
      if (info.length === 0) return null;
      if (type === "corplist") {
        const total =
          get<{ n: number }>(
            `select count(*) n from characters where corporation_id = ? and name is not null`,
            id,
          )?.n ?? 0;
        const characters =
          offset < total
            ? all(
                `select id character_id, name from characters where corporation_id = ? and name is not null order by name limit ? offset ?`,
                id,
                PAGE_SIZE,
                offset,
              )
            : [];
        return { info, characters, pagination: pagination(page, total) };
      }
      const departed = type === "corpdeparted";
      const where = departed ? "and end_date is not null" : "";
      const total =
        get<{ n: number }>(`select count(*) n from char_corp_history where corporation_id = ? ${where}`, id)
          ?.n ?? 0;
      const characters =
        offset < total
          ? all(
              `select character_id id, ${fmt("start_date")} start_date, ${fmt("end_date")} end_date
               from char_corp_history where corporation_id = ? ${where}
               order by ${departed ? "end_date" : "start_date"} desc limit ? offset ?`,
              id,
              PAGE_SIZE,
              offset,
            )
          : [];
      return { characters, pagination: pagination(page, total) };
    }
    case "allilist": {
      cacheTag(`alliance:${id}`);
      const info = all(
        `select id alliance_id, name, member_count memberCount from alliances where id = ? and name is not null limit 1`,
        id,
      );
      if (info.length === 0) return null;
      const total =
        get<{ n: number }>(`select count(*) n from characters where alliance_id = ? and name is not null`, id)
          ?.n ?? 0;
      const characters =
        offset < total
          ? all(
              `select id character_id, name from characters where alliance_id = ? and name is not null order by name limit ? offset ?`,
              id,
              PAGE_SIZE,
              offset,
            )
          : [];
      return { info, characters, pagination: pagination(page, total) };
    }
    default:
      return {};
  }
}

/** Port of www/controllers/autocomplete.js (devbridge autocomplete format). */
export function autocomplete(query: string) {
  const name = query.toLowerCase();
  const like = `${name.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const out: { value: string; data: { type: string; groupBy: string; id: number } }[] = [];
  const push = (type: string, rows: { id: number; name: string; closed: number }[]) => {
    for (const r of rows)
      out.push({
        value: r.closed ? `${r.name} (${type === "character" ? "recycled" : "closed"})` : r.name,
        data: { type, groupBy: `${type}s`, id: r.id },
      });
  };
  push(
    "character",
    all(
      `select id, name, corporation_id = 1000001 closed from characters
       where lower(name) = ? or lower(name) like ? escape '\\' order by name limit 10`,
      name,
      like,
    ),
  );
  for (const col of ["name", "ticker"] as const)
    push(
      "corporation",
      all(
        `select id, name, coalesce(member_count_esi, member_count_tracked, 0) = 0 closed from corporations
         where name is not null and (lower(${col}) = ? or lower(${col}) like ? escape '\\')
         order by name, coalesce(member_count_esi, member_count_tracked) desc limit 10`,
        name,
        like,
      ),
    );
  for (const col of ["name", "ticker"] as const)
    push(
      "alliance",
      all(
        `select id, name, member_count = 0 closed from alliances
         where name is not null and (lower(${col}) = ? or lower(${col}) like ? escape '\\')
         order by name, member_count desc limit 10`,
        name,
        like,
      ),
    );
  return { suggestions: out };
}
