import type { Db } from "@evetrace/db";
import { nowSec } from "./util";

type Kind = "character" | "corporation" | "alliance";
type Scalar = string | number | boolean | null | undefined;

const norm = (v: Scalar): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === "boolean") return v ? "1" : "0";
  return String(v);
};

/**
 * Compare old vs. new field values and write one entity_changes row per difference.
 * Skipped entirely when the entity has never been filled (`isInitialFill`), so the first
 * ESI fetch doesn't flood the change log with "null → value" entries.
 * Returns the names of the fields that changed.
 */
export function recordChanges(
  db: Db,
  kind: Kind,
  id: number,
  before: Record<string, Scalar>,
  after: Record<string, Scalar>,
  isInitialFill: boolean,
): string[] {
  const changed: string[] = [];
  const stmt = db.$client.prepare(
    `insert into entity_changes (entity_type, entity_id, field, old_value, new_value, detected_at) values (?, ?, ?, ?, ?, ?)`,
  );
  const t = nowSec();
  for (const field of Object.keys(after)) {
    const o = norm(before[field]);
    const n = norm(after[field]);
    if (o === n) continue;
    changed.push(field);
    if (!isInitialFill) stmt.run(kind, id, field, o, n, t);
  }
  return changed;
}

/** Record a single change unconditionally (e.g. biomass, affiliation moves). */
export function logChange(db: Db, kind: Kind, id: number, field: string, oldValue: Scalar, newValue: Scalar) {
  db.$client
    .prepare(
      `insert into entity_changes (entity_type, entity_id, field, old_value, new_value, detected_at) values (?, ?, ?, ?, ?, ?)`,
    )
    .run(kind, id, field, norm(oldValue), norm(newValue), nowSec());
}
