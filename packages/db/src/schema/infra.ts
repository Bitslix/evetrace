import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

const ts = (name: string) => integer(name, { mode: "timestamp" });

/**
 * Persistent job queue (replaces Redis sets/locks of the old crons).
 * A job is claimed by setting locked_until; dedupe_key prevents duplicate pending work.
 */
export const jobs = sqliteTable(
  "jobs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    type: text("type").notNull(),
    dedupeKey: text("dedupe_key").unique(),
    payload: text("payload").notNull().default("{}"),
    /** Lower runs first. */
    priority: integer("priority").notNull().default(100),
    runAt: ts("run_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    lockedUntil: ts("locked_until"),
    lastError: text("last_error"),
    createdAt: ts("created_at").notNull(),
  },
  (t) => [index("jobs_ready_idx").on(t.lockedUntil, t.runAt, t.priority), index("jobs_type_idx").on(t.type)],
);

/** ETag cache for ESI requests (304 = no change, no work). */
export const esiEtags = sqliteTable("esi_etags", {
  url: text("url").primaryKey(),
  etag: text("etag").notNull(),
  expiresAt: ts("expires_at"),
  updatedAt: ts("updated_at").notNull(),
});

/** Last run of each scheduled job type (for the admin/status page). */
export const jobRuns = sqliteTable("job_runs", {
  type: text("type").primaryKey(),
  lastStartedAt: ts("last_started_at"),
  lastFinishedAt: ts("last_finished_at"),
  lastStatus: text("last_status"),
  lastError: text("last_error"),
  runCount: integer("run_count").notNull().default(0),
});
