import type { Db } from "@evetrace/db";
import { MIN_ENTITY_ID } from "@evetrace/shared";
import { nowSec } from "./util";

type Kind = "character" | "corporation" | "alliance";

const TABLE: Record<Kind, string> = {
  character: "characters",
  corporation: "corporations",
  alliance: "alliances",
};

const valid = (id: number | null | undefined): id is number =>
  typeof id === "number" && Number.isInteger(id) && id >= MIN_ENTITY_ID;

/**
 * Make sure entity rows exist (port of classes/entity.js `insert ignore`).
 * Returns the ids that were newly created. Corporations get is_npc set from their id range.
 */
export function ensureEntities(db: Db, kind: Kind, ids: Iterable<number | null | undefined>): number[] {
  const unique = [...new Set([...ids].filter(valid))];
  if (unique.length === 0) return [];
  const created: number[] = [];
  const t = nowSec();
  const stmt =
    kind === "corporation"
      ? db.$client.prepare(
          `insert into corporations (id, is_npc, created_at) values (?, ?, ?) on conflict(id) do nothing`,
        )
      : db.$client.prepare(
          `insert into ${TABLE[kind]} (id, created_at) values (?, ?) on conflict(id) do nothing`,
        );
  db.$client.transaction(() => {
    for (const id of unique) {
      const r = kind === "corporation" ? stmt.run(id, id <= 1_999_999 ? 1 : 0, t) : stmt.run(id, t);
      if (r.changes > 0) created.push(id);
    }
  })();
  return created;
}

export interface Affiliation {
  characterId?: number | null;
  corporationId?: number | null;
  allianceId?: number | null;
}

/** Ensure every id referenced by a set of affiliations (killmail participants, ESI payloads). */
export function ensureAffiliations(db: Db, rows: Affiliation[]): { characters: number[] } {
  ensureEntities(
    db,
    "alliance",
    rows.map((r) => r.allianceId),
  );
  ensureEntities(
    db,
    "corporation",
    rows.map((r) => r.corporationId),
  );
  const characters = ensureEntities(
    db,
    "character",
    rows.map((r) => r.characterId),
  );
  return { characters };
}

export function markCorpRecalc(db: Db, ...ids: (number | null | undefined)[]) {
  const stmt = db.$client.prepare(`update corporations set needs_recalc = 1 where id = ?`);
  for (const id of ids) if (valid(id)) stmt.run(id);
}

export function markAllianceRecalc(db: Db, ...ids: (number | null | undefined)[]) {
  const stmt = db.$client.prepare(`update alliances set needs_recalc = 1 where id = ?`);
  for (const id of ids) if (valid(id)) stmt.run(id);
}
