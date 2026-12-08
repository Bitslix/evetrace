import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp" });

/**
 * Mirror of ESI /characters/{id}/corporationhistory.
 * end_date is derived locally from the next record's start_date (ordered by record_id);
 * open stints are closed when the character is biomassed (Doomheim).
 */
export const charCorpHistory = sqliteTable(
  "char_corp_history",
  {
    recordId: integer("record_id").primaryKey(),
    characterId: integer("character_id").notNull(),
    corporationId: integer("corporation_id").notNull(),
    startDate: ts("start_date").notNull(),
    endDate: ts("end_date"),
    isDeleted: integer("is_deleted", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    index("cch_character_idx").on(t.characterId, t.startDate),
    index("cch_corp_start_idx").on(t.corporationId, t.startDate),
    index("cch_corp_end_idx").on(t.corporationId, t.endDate),
    // Home board: latest joins across all characters.
    index("cch_start_idx").on(t.startDate),
  ],
);

/** Mirror of ESI /corporations/{id}/alliancehistory (alliance_id null = no alliance). */
export const corpAllianceHistory = sqliteTable(
  "corp_alliance_history",
  {
    corporationId: integer("corporation_id").notNull(),
    recordId: integer("record_id").notNull(),
    allianceId: integer("alliance_id"),
    startDate: ts("start_date").notNull(),
    endDate: ts("end_date"),
    isDeleted: integer("is_deleted", { mode: "boolean" }).notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.corporationId, t.recordId] }),
    index("cah_alliance_idx").on(t.allianceId, t.startDate),
    // Home board: latest corporation → alliance moves.
    index("cah_start_idx").on(t.startDate),
  ],
);

/**
 * Generic change log: every field change the worker detects (name, ticker, CEO, executor,
 * tax rate, description, faction, biomass, ...). This feeds the timelines.
 */
export const entityChanges = sqliteTable(
  "entity_changes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entityType: text("entity_type", { enum: ["character", "corporation", "alliance"] }).notNull(),
    entityId: integer("entity_id").notNull(),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    detectedAt: ts("detected_at").notNull(),
  },
  (t) => [
    index("changes_entity_idx").on(t.entityType, t.entityId, t.detectedAt),
    index("changes_detected_idx").on(t.detectedAt),
  ],
);

/** Security status over time (written only when it changes). */
export const secStatusSnapshots = sqliteTable(
  "sec_status_snapshots",
  {
    characterId: integer("character_id").notNull(),
    recordedAt: ts("recorded_at").notNull(),
    value: real("value").notNull(),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.recordedAt] })],
);

/** Daily member counts for corps and alliances (replaces mc_2..mc_7 of the old schema). */
export const memberSnapshots = sqliteTable(
  "member_snapshots",
  {
    entityType: text("entity_type", { enum: ["corporation", "alliance"] }).notNull(),
    entityId: integer("entity_id").notNull(),
    /** YYYY-MM-DD (UTC) */
    day: text("day").notNull(),
    memberCount: integer("member_count").notNull(),
    corpCount: integer("corp_count"),
  },
  (t) => [primaryKey({ columns: [t.entityType, t.entityId, t.day] })],
);
