import "server-only";
import { all, ftsQuery, type Kind } from "./db";

export interface SearchHit {
  kind: Kind;
  id: number;
  name: string;
  ticker: string | null;
  /** Corp/alliance members; for characters the corporation id (for the subtitle). */
  members: number | null;
  sub: string | null;
  closed: boolean;
}

/**
 * Grouped name/ticker search over the FTS5 index. Exact matches first, then corps/alliances
 * by size – mirrors the ordering of the old autocomplete.
 */
export function search(input: string, perKind = 8): SearchHit[] {
  const q = ftsQuery(input);
  if (!q) return [];
  const needle = input.trim().toLowerCase();
  const rows = all<{ id: number; kind: Kind; name: string; ticker: string | null; rank: number }>(
    `select rowid id, kind, name, ticker, rank from search_index where search_index match ? order by rank limit 300`,
    q,
  );
  if (rows.length === 0) return [];

  const ids = (k: Kind) => rows.filter((r) => r.kind === k).map((r) => r.id);
  const inList = (xs: number[]) => (xs.length ? xs.join(",") : "null");
  const chars = new Map(
    all<{ id: number; corp: string | null; biomassed: number }>(
      `select c.id, co.name corp, c.is_biomassed biomassed from characters c left join corporations co on co.id = c.corporation_id
       where c.id in (${inList(ids("character"))})`,
    ).map((r) => [r.id, r]),
  );
  const corps = new Map(
    all<{ id: number; members: number | null; closed: number; alli: string | null }>(
      `select co.id, coalesce(co.member_count_esi, co.member_count_tracked) members, co.is_closed closed, a.name alli
       from corporations co left join alliances a on a.id = co.alliance_id where co.id in (${inList(ids("corporation"))})`,
    ).map((r) => [r.id, r]),
  );
  const allis = new Map(
    all<{ id: number; members: number; closed: number }>(
      `select id, member_count members, is_closed closed from alliances where id in (${inList(ids("alliance"))})`,
    ).map((r) => [r.id, r]),
  );

  const hits: SearchHit[] = rows.map((r) => {
    if (r.kind === "character") {
      const c = chars.get(r.id);
      return {
        kind: r.kind,
        id: r.id,
        name: r.name,
        ticker: null,
        members: null,
        sub: c?.biomassed ? "biomassed" : (c?.corp ?? null),
        closed: Boolean(c?.biomassed),
      };
    }
    if (r.kind === "corporation") {
      const c = corps.get(r.id);
      return {
        kind: r.kind,
        id: r.id,
        name: r.name,
        ticker: r.ticker,
        members: c?.members ?? null,
        sub: c?.alli ?? null,
        closed: Boolean(c?.closed),
      };
    }
    const a = allis.get(r.id);
    return {
      kind: r.kind,
      id: r.id,
      name: r.name,
      ticker: r.ticker,
      members: a?.members ?? null,
      sub: null,
      closed: Boolean(a?.closed),
    };
  });

  const score = (h: SearchHit) =>
    (h.name.toLowerCase() === needle || h.ticker?.toLowerCase() === needle ? 1e12 : 0) +
    (h.closed ? -1e9 : 0) +
    (h.members ?? 0);
  const out: SearchHit[] = [];
  for (const kind of ["character", "corporation", "alliance"] as const) {
    const group = hits.filter((h) => h.kind === kind);
    if (kind !== "character") group.sort((a, b) => score(b) - score(a));
    else
      group.sort((a, b) => Number(b.name.toLowerCase() === needle) - Number(a.name.toLowerCase() === needle));
    out.push(...group.slice(0, perKind));
  }
  return out;
}
