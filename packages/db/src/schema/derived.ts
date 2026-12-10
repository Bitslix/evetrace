import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp" });

/** Killmail activity per character by UTC weekday (0 = Sunday) and hour. */
export const activityHourly = sqliteTable(
  "activity_hourly",
  {
    characterId: integer("character_id").notNull(),
    weekday: integer("weekday").notNull(),
    hour: integer("hour").notNull(),
    kills: integer("kills").notNull().default(0),
    losses: integer("losses").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.weekday, t.hour] })],
);

/** Killmail activity per character per month (YYYY-MM). */
export const activityMonthly = sqliteTable(
  "activity_monthly",
  {
    characterId: integer("character_id").notNull(),
    month: text("month").notNull(),
    kills: integer("kills").notNull().default(0),
    losses: integer("losses").notNull().default(0),
    iskDestroyed: real("isk_destroyed").notNull().default(0),
    iskLost: real("isk_lost").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.month] })],
);

/** How often two characters appeared on the same side of a killmail (charA < charB). */
export const copilotPairs = sqliteTable(
  "copilot_pairs",
  {
    charA: integer("char_a").notNull(),
    charB: integer("char_b").notNull(),
    sharedKills: integer("shared_kills").notNull().default(0),
    firstSeen: ts("first_seen").notNull(),
    lastSeen: ts("last_seen").notNull(),
  },
  (t) => [primaryKey({ columns: [t.charA, t.charB] }), index("copilot_b_idx").on(t.charB)],
);

/** Cached alt-detection results; signals_json holds the per-signal breakdown shown in the UI. */
export const altCandidates = sqliteTable(
  "alt_candidates",
  {
    characterId: integer("character_id").notNull(),
    candidateId: integer("candidate_id").notNull(),
    score: real("score").notNull(),
    signalsJson: text("signals_json").notNull(),
    computedAt: ts("computed_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.characterId, t.candidateId] }),
    index("alt_score_idx").on(t.characterId, t.score),
  ],
);

/** Detected corp-level events (mass exodus, mass join, CEO change, alliance switch). */
export const corpEvents = sqliteTable(
  "corp_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    corporationId: integer("corporation_id").notNull(),
    type: text("type", { enum: ["mass_exodus", "mass_join", "ceo_change", "alliance_switch"] }).notNull(),
    occurredAt: ts("occurred_at").notNull(),
    detailsJson: text("details_json").notNull(),
  },
  (t) => [index("corp_events_corp_idx").on(t.corporationId, t.occurredAt)],
);

/**
 * Lower bound for a character's skill points: the required skills (with prerequisites) of the
 * ships, weapons and fitted modules on their last killmails. Filled by the `skill-estimate` job.
 */
export const characterSkillEstimates = sqliteTable("character_skill_estimates", {
  characterId: integer("character_id").primaryKey(),
  minSp: integer("min_sp").notNull(),
  /** Skills in the closure. */
  skillCount: integer("skill_count").notNull(),
  killmailsUsed: integer("killmails_used").notNull(),
  /** Ship types from zKillboard's lifetime list of ships flown on kills, beyond our own killmails. */
  zkillShipTypes: integer("zkill_ship_types").notNull().default(0),
  oldestKillmailAt: ts("oldest_killmail_at"),
  /** Newest killmail used: a newer `characters.last_killmail_at` makes the estimate stale. */
  newestKillmailAt: ts("newest_killmail_at"),
  /** Type with the largest SP share, for the tooltip. */
  topTypeId: integer("top_type_id"),
  /** Types without skill data (neither SDE nor EVE Ref); their requirements are missing. */
  unknownTypes: integer("unknown_types").notNull().default(0),
  /** `sde:build` the estimate was computed with. */
  sdeBuild: integer("sde_build"),
  computedAt: ts("computed_at").notNull(),
});

/**
 * A pilot who linked their character through EVE SSO ("Verify me"), scope esi-skills.read_skills.v1
 * only. Worker-only: the web app never reads this table. The refresh token is AES-256-GCM encrypted
 * with SSO_TOKEN_KEY, which only the worker has.
 */
export const characterSso = sqliteTable("character_sso", {
  characterId: integer("character_id").primaryKey(),
  /** JWT `owner`: changes when the character is transferred to another account. */
  ownerHash: text("owner_hash").notNull(),
  /** Null after the link was revoked or broke. */
  refreshTokenEnc: text("refresh_token_enc"),
  scopes: text("scopes").notNull(),
  linkedAt: ts("linked_at").notNull(),
  refreshedAt: ts("refreshed_at"),
  /** The refresh token was rejected (access revoked at Fenris Creations, or a character transfer). */
  revokedAt: ts("revoked_at"),
  lastError: text("last_error"),
});

/** Real skill points of a linked pilot, read through EVE SSO. Shown instead of the estimate. */
export const characterSkillPoints = sqliteTable("character_skill_points", {
  characterId: integer("character_id").primaryKey(),
  totalSp: integer("total_sp").notNull(),
  unallocatedSp: integer("unallocated_sp").notNull().default(0),
  /** Last successful read from ESI. */
  fetchedAt: ts("fetched_at").notNull(),
  /** First link through SSO. */
  verifiedAt: ts("verified_at").notNull(),
  /** The link broke (see character_sso): the value is no longer kept current. */
  revokedAt: ts("revoked_at"),
});

/** One row per change of a linked pilot's skill points. */
export const characterSpHistory = sqliteTable(
  "character_sp_history",
  {
    characterId: integer("character_id").notNull(),
    recordedAt: ts("recorded_at").notNull(),
    totalSp: integer("total_sp").notNull(),
  },
  (t) => [primaryKey({ columns: [t.characterId, t.recordedAt] })],
);

/** Precomputed blobs (top lists, stats) – replaces the Redis keys of the old site. */
export const kvCache = sqliteTable("kv_cache", {
  key: text("key").primaryKey(),
  json: text("json").notNull(),
  updatedAt: ts("updated_at").notNull(),
});

/**
 * Threads in the official forum's Character Bazaar. A sale thread is posted by the character being
 * sold, so the author is the character. Only an indication of a transfer: the forum is not
 * authoritative and private transfers never show up here.
 */
export const bazaarListings = sqliteTable(
  "bazaar_listings",
  {
    topicId: integer("topic_id").primaryKey(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    /** Forum display name of the thread's author (= the character for sale threads). */
    authorName: text("author_name").notNull(),
    /** Resolved through ESI /universe/ids/; null until resolved or when the name is unknown. */
    characterId: integer("character_id"),
    /** wts = selling, wtb = buying (author is the buyer), other = anything else. */
    kind: text("kind").notNull(),
    /** Title says sold. */
    sold: integer("sold", { mode: "boolean" }).notNull().default(false),
    closed: integer("closed", { mode: "boolean" }).notNull().default(false),
    postsCount: integer("posts_count").notNull().default(0),
    createdAt: ts("created_at").notNull(),
    lastPostedAt: ts("last_posted_at"),
    fetchedAt: ts("fetched_at").notNull(),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [index("bazaar_character_idx").on(t.characterId, t.createdAt)],
);

/**
 * Threads in the official forum's recruitment sections (Recruitment Center and the language
 * boards). The author is a character, usually a recruiter of the advertised corporation; their
 * corporation and alliance are taken from ESI when the thread is first seen. Threads by pilots who
 * are themselves looking for a corporation are kept, but never matched to one.
 */
export const recruitmentAds = sqliteTable(
  "recruitment_ads",
  {
    topicId: integer("topic_id").primaryKey(),
    categoryId: integer("category_id").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    authorName: text("author_name").notNull(),
    /** Title reads like a pilot looking for a corporation, not like an advert. */
    seeking: integer("seeking", { mode: "boolean" }).notNull().default(false),
    closed: integer("closed", { mode: "boolean" }).notNull().default(false),
    postsCount: integer("posts_count").notNull().default(0),
    createdAt: ts("created_at").notNull(),
    lastPostedAt: ts("last_posted_at"),
    fetchedAt: ts("fetched_at").notNull(),
    /** Resolved through ESI (ids + affiliation); null until resolved or when the name is unknown. */
    characterId: integer("character_id"),
    corporationId: integer("corporation_id"),
    allianceId: integer("alliance_id"),
    resolvedAt: ts("resolved_at"),
  },
  (t) => [
    index("recruitment_ads_corp_idx").on(t.corporationId, t.lastPostedAt),
    index("recruitment_ads_alliance_idx").on(t.allianceId, t.lastPostedAt),
    index("recruitment_ads_posted_idx").on(t.lastPostedAt),
  ],
);

/**
 * Wars from ESI /wars/{id}/. A war is live from `started` (24 h after `declared`) until `finished`
 * (null while it runs); a retracted war still runs until `finished`.
 */
export const wars = sqliteTable(
  "wars",
  {
    id: integer("id").primaryKey(),
    declared: ts("declared").notNull(),
    started: ts("started"),
    finished: ts("finished"),
    retracted: ts("retracted"),
    mutual: integer("mutual", { mode: "boolean" }).notNull().default(false),
    openForAllies: integer("open_for_allies", { mode: "boolean" }).notNull().default(false),
    aggressorIsk: real("aggressor_isk").notNull().default(0),
    aggressorShips: integer("aggressor_ships").notNull().default(0),
    defenderIsk: real("defender_isk").notNull().default(0),
    defenderShips: integer("defender_ships").notNull().default(0),
    fetchedAt: ts("fetched_at").notNull(),
  },
  (t) => [index("wars_finished_idx").on(t.finished)],
);

/** Who fights in a war: the aggressor, the defender and the defender's allies (corps or alliances). */
export const warSides = sqliteTable(
  "war_sides",
  {
    warId: integer("war_id").notNull(),
    entityId: integer("entity_id").notNull(),
    /** "corporation" or "alliance". */
    entityType: text("entity_type").notNull(),
    /** "aggressor", "defender" or "ally" (allies fight on the defender's side). */
    side: text("side").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.warId, t.entityId] }),
    index("war_sides_entity_idx").on(t.entityId, t.warId),
  ],
);
