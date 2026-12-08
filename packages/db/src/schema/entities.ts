import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp" });
const bool = (name: string) => integer(name, { mode: "boolean" });

/**
 * Characters. Rows are created as bare ids when discovered (killmails, member lists, histories)
 * and filled in by the worker (`refresh-character`, `affiliation-sweep`).
 */
export const characters = sqliteTable(
  "characters",
  {
    id: integer("id").primaryKey(),
    name: text("name"),
    corporationId: integer("corporation_id"),
    allianceId: integer("alliance_id"),
    factionId: integer("faction_id"),
    birthday: ts("birthday"),
    gender: text("gender"),
    raceId: integer("race_id"),
    bloodlineId: integer("bloodline_id"),
    securityStatus: real("security_status"),
    title: text("title"),
    isBiomassed: bool("is_biomassed").notNull().default(false),
    biomassedAt: ts("biomassed_at"),
    /** Corp history must be (re)fetched. */
    historyStale: bool("history_stale").notNull().default(true),
    /** 0 = hot (recent change / viewed), 1 = active, 2 = normal, 3 = dormant. Drives affiliation check cadence. */
    priorityTier: integer("priority_tier").notNull().default(2),
    lastEmploymentChange: ts("last_employment_change"),
    lastKillmailAt: ts("last_killmail_at"),
    /**
     * Latest killmail showing a ship, weapon or fitted module that an alpha clone cannot use.
     * ESI does not expose clone state, so this is the only public evidence of omega.
     */
    omegaSeenAt: ts("omega_seen_at"),
    omegaTypeId: integer("omega_type_id"),
    omegaKillmailId: integer("omega_killmail_id"),
    lastEsiUpdate: ts("last_esi_update"),
    lastAffiliationCheck: ts("last_affiliation_check"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("characters_name_idx").on(t.name),
    index("characters_last_km_idx").on(t.lastKillmailAt),
    index("characters_corp_idx").on(t.corporationId),
    index("characters_alliance_idx").on(t.allianceId),
    index("characters_esi_update_idx").on(t.lastEsiUpdate),
    index("characters_aff_idx").on(t.priorityTier, t.lastAffiliationCheck),
    index("characters_history_stale_idx").on(t.historyStale),
    index("characters_birthday_idx").on(t.birthday),
  ],
);

export const corporations = sqliteTable(
  "corporations",
  {
    id: integer("id").primaryKey(),
    name: text("name"),
    ticker: text("ticker"),
    allianceId: integer("alliance_id"),
    factionId: integer("faction_id"),
    ceoId: integer("ceo_id"),
    creatorId: integer("creator_id"),
    dateFounded: ts("date_founded"),
    homeStationId: integer("home_station_id"),
    taxRate: real("tax_rate"),
    warEligible: bool("war_eligible"),
    url: text("url"),
    description: text("description"),
    /** Member count as reported by ESI. */
    memberCountEsi: integer("member_count_esi"),
    /** Members we know about (characters currently in this corp). */
    memberCountTracked: integer("member_count_tracked").notNull().default(0),
    /** Member change vs. 7 / 30 days ago (from member_snapshots). */
    delta7d: integer("delta_7d").notNull().default(0),
    delta30d: integer("delta_30d").notNull().default(0),
    avgSecStatus: real("avg_sec_status"),
    /** 0-9 activity level: floor(ln(joins in last 90 days)). Ported from recalculate_corporations.js. */
    activity: integer("activity").notNull().default(0),
    isNpc: bool("is_npc").notNull().default(false),
    isClosed: bool("is_closed").notNull().default(false),
    needsRecalc: bool("needs_recalc").notNull().default(true),
    lastEsiUpdate: ts("last_esi_update"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("corporations_name_idx").on(t.name),
    index("corporations_ticker_idx").on(t.ticker),
    index("corporations_alliance_idx").on(t.allianceId),
    index("corporations_ceo_idx").on(t.ceoId),
    index("corporations_creator_idx").on(t.creatorId),
    // Home board: corporations founded this week.
    index("corporations_founded_idx").on(t.dateFounded),
    index("corporations_members_idx").on(t.memberCountEsi),
    index("corporations_esi_update_idx").on(t.lastEsiUpdate),
    index("corporations_recalc_idx").on(t.needsRecalc),
  ],
);

export const alliances = sqliteTable(
  "alliances",
  {
    id: integer("id").primaryKey(),
    name: text("name"),
    ticker: text("ticker"),
    executorCorpId: integer("executor_corp_id"),
    creatorId: integer("creator_id"),
    creatorCorpId: integer("creator_corp_id"),
    dateFounded: ts("date_founded"),
    factionId: integer("faction_id"),
    memberCount: integer("member_count").notNull().default(0),
    corpCount: integer("corp_count").notNull().default(0),
    delta7d: integer("delta_7d").notNull().default(0),
    delta30d: integer("delta_30d").notNull().default(0),
    avgSecStatus: real("avg_sec_status"),
    isClosed: bool("is_closed").notNull().default(false),
    needsRecalc: bool("needs_recalc").notNull().default(true),
    lastEsiUpdate: ts("last_esi_update"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [
    index("alliances_name_idx").on(t.name),
    index("alliances_ticker_idx").on(t.ticker),
    index("alliances_members_idx").on(t.memberCount),
    index("alliances_esi_update_idx").on(t.lastEsiUpdate),
  ],
);
