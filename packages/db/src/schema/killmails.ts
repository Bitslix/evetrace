import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp" });
const bool = (name: string) => integer(name, { mode: "boolean" });

/** Killmails ingested from the zKillboard R2Z2 feed. */
export const killmails = sqliteTable(
  "killmails",
  {
    id: integer("id").primaryKey(),
    hash: text("hash").notNull(),
    time: ts("time").notNull(),
    solarSystemId: integer("solar_system_id").notNull(),
    victimShipTypeId: integer("victim_ship_type_id"),
    totalValue: real("total_value"),
    isNpc: bool("is_npc").notNull().default(false),
    isSolo: bool("is_solo").notNull().default(false),
    attackerCount: integer("attacker_count").notNull().default(0),
    warId: integer("war_id"),
    /**
     * Distinct type ids fitted on the victim (low/mid/high, rigs, subsystems), sorted and comma
     * separated. '' = nothing fitted, null = not known (killmail stored before this was recorded).
     */
    victimFit: text("victim_fit"),
    /** Activity/co-pilot aggregates already applied for this killmail. */
    aggregated: bool("aggregated").notNull().default(false),
  },
  (t) => [
    index("killmails_time_idx").on(t.time),
    index("killmails_system_idx").on(t.solarSystemId, t.time),
    index("killmails_aggregated_idx").on(t.aggregated),
  ],
);

/** Every participant (victim + attackers) of a killmail. One row per (killmail, slot). */
export const killmailParticipants = sqliteTable(
  "killmail_participants",
  {
    killmailId: integer("killmail_id").notNull(),
    /** 0 = victim, 1..n = attacker index */
    slot: integer("slot").notNull(),
    characterId: integer("character_id"),
    corporationId: integer("corporation_id"),
    allianceId: integer("alliance_id"),
    factionId: integer("faction_id"),
    shipTypeId: integer("ship_type_id"),
    weaponTypeId: integer("weapon_type_id"),
    isVictim: bool("is_victim").notNull(),
    finalBlow: bool("final_blow").notNull().default(false),
    damage: integer("damage").notNull().default(0),
    /** Denormalised for fast per-character time queries. */
    time: ts("time").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.killmailId, t.slot] }),
    index("kmp_character_idx").on(t.characterId, t.time),
    index("kmp_corp_idx").on(t.corporationId, t.time),
    index("kmp_alliance_idx").on(t.allianceId, t.time),
  ],
);

/**
 * The R2Z2 packages exactly as zKillboard served them (killmail_id, hash, esi, zkb, sequence_id,
 * uploaded_at), kept for KILLMAIL_FEED_RETENTION_HOURS. Read by GET /api/internal/killmails so
 * sister services on the same IP need not poll R2Z2 themselves. `received_at` is unix seconds.
 */
export const killmailFeed = sqliteTable(
  "killmail_feed",
  {
    seq: integer("seq").primaryKey(),
    receivedAt: integer("received_at").notNull(),
    package: text("package").notNull(),
  },
  (t) => [index("killmail_feed_received_at_idx").on(t.receivedAt)],
);
