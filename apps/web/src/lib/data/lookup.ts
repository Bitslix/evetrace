// Deliberately free of `server-only`: also used by src/proxy.ts, which is not a React server bundle.
import { getDb } from "@evetrace/db";

export type Kind = "character" | "corporation" | "alliance";

const TABLE: Record<Kind, string> = {
  character: "characters",
  corporation: "corporations",
  alliance: "alliances",
};

/** Turn free text into a safe FTS5 prefix query: every word must match as a prefix. */
export function ftsQuery(input: string): string | null {
  const words = input
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 6);
  if (words.length === 0) return null;
  return words.map((w) => `"${w.replace(/"/g, "")}"*`).join(" ");
}

/** Resolve an exact (case-insensitive) name to an id via the FTS index. */
export function idByName(kind: Kind, name: string): number | null {
  const q = ftsQuery(name);
  if (!q) return null;
  const target = name.trim().toLowerCase();
  const rows = getDb()
    .$client.prepare(
      `select rowid id, name from search_index where search_index match ? and kind = ? limit 200`,
    )
    .all(q, kind) as { id: number; name: string }[];
  const hit = rows.find((r) => r.name.toLowerCase() === target || r.name.toLowerCase() === `${target}.`);
  return hit?.id ?? null;
}

export function entityExists(kind: Kind, id: number): boolean {
  return Boolean(getDb().$client.prepare(`select 1 from ${TABLE[kind]} where id = ?`).get(id));
}
