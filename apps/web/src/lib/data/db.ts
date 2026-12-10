import "server-only";
import { getDb } from "@evetrace/db";

export type { Kind } from "./lookup";

import type { Kind } from "./lookup";

/** Log statements slower than SLOW_QUERY_MS (unset = off). Read lazily: .env is loaded by @evetrace/db. */
function timed<T>(sql: string, run: () => T): T {
  const SLOW_MS = Number(process.env.SLOW_QUERY_MS) || 0;
  if (!SLOW_MS) return run();
  const t = performance.now();
  const out = run();
  const ms = performance.now() - t;
  if (ms >= SLOW_MS)
    console.warn(`[slow-query] ${ms.toFixed(0)} ms: ${sql.replace(/\s+/g, " ").slice(0, 220)}`);
  return out;
}

/** Raw prepared-statement helpers on the shared better-sqlite3 connection. */
export function all<T>(sql: string, ...params: unknown[]): T[] {
  return timed(sql, () =>
    getDb()
      .$client.prepare(sql)
      .all(...params),
  ) as T[];
}

export function get<T>(sql: string, ...params: unknown[]): T | undefined {
  return timed(sql, () =>
    getDb()
      .$client.prepare(sql)
      .get(...params),
  ) as T | undefined;
}

export function kv<T>(key: string): { value: T; updatedAt: number } | null {
  const row = get<{ json: string; updated_at: number }>(
    `select json, updated_at from kv_cache where key = ?`,
    key,
  );
  return row ? { value: JSON.parse(row.json) as T, updatedAt: row.updated_at } : null;
}

/**
 * The web app's only writes: queueing a job. The worker holds the write lock for a few milliseconds
 * at a time (rarely up to ~0.7 s), so this normally goes straight through. Should it ever time out,
 * the page still renders; the next visit or auto-refresh asks again.
 */
function enqueue(write: () => unknown): void {
  try {
    write();
  } catch (err) {
    console.warn(`[enqueue] skipped: ${err instanceof Error ? err.message : err}`);
  }
}

/** Visitor-triggered fetches that may jump the queue at once; beyond this they wait their turn. */
const URGENT_CAP = 200;
const URGENT = 5;
/** Over the cap: still ahead of scheduled runs (80) and sweep follow-ups (90). */
const BACKLOG = 50;

/**
 * Ask the worker to fetch an entity now (unknown id opened in the browser).
 * Deduplicated per entity: a thousand visits to one corp are still one job. Priority 5 jumps
 * ahead of all sweeps, but only while fewer than URGENT_CAP such fetches are waiting, so a
 * script walking random ids cannot push every visitor's fetch to the back.
 */
export function requestRefresh(kind: Kind, id: number): void {
  const type = `refresh-${kind}`;
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       select ?, ?, ?, case when (
           select count(*) from jobs
           where type in ('refresh-character', 'refresh-corporation', 'refresh-alliance') and priority <= ?
         ) < ? then ? else ? end, unixepoch(), 3, unixepoch()
       where true
       on conflict(dedupe_key) do update set priority = min(jobs.priority, excluded.priority)`,
      )
      .run(type, `${type}:${id}`, JSON.stringify({ id }), URGENT, URGENT_CAP, URGENT, BACKLOG),
  );
}

/** Pending zKillboard backfills; with more queued, a visit adds none (the live feed still runs). */
const BACKFILL_CAP = 50;

export { entityExists, ftsQuery, idByName } from "./lookup";

/**
 * Ask the worker to pull the latest killmails of an entity from zKillboard, so "last activity"
 * also covers pilots the live feed has not seen yet. At most once a day per entity: the worker
 * records each run under `killmail-backfill:<kind>:<id>` in kv_cache.
 */
export function requestKillmailBackfill(kind: Kind, id: number): void {
  const key = `killmail-backfill:${kind}:${id}`;
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       select 'killmail-backfill', ?, ?, 6, unixepoch(), 2, unixepoch()
       where not exists (select 1 from kv_cache where key = ? and updated_at > unixepoch() - 86400)
         and (select count(*) from jobs where type = 'killmail-backfill') < ?
       on conflict(dedupe_key) do nothing`,
      )
      .run(key, JSON.stringify({ kind, id }), key, BACKFILL_CAP),
  );
}

/** Pending skill estimates; with more queued, a visit adds none (bots must not flood the queue). */
const SKILL_ESTIMATE_CAP = 100;
/** Behind visitor refreshes (5/6) and their backlog (50), ahead of scheduled runs (80). */
const SKILL_ESTIMATE_PRIORITY = 60;

/**
 * Ask the worker for a character's skill point floor when there is none yet, a newer killmail
 * than the newest one it used, or the SDE build changed. Nothing without imported skill data.
 * A job that used up its attempts is revived an hour later, so one bad run does not stick forever.
 */
export function requestSkillEstimate(id: number): void {
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       select 'skill-estimate', ?, ?, ?, unixepoch(), 3, unixepoch()
       where exists (select 1 from sde_skill_ranks)
         and (select count(*) from jobs where type = 'skill-estimate') < ?
         and not exists (
           select 1 from character_skill_estimates e
           where e.character_id = ?
             and coalesce(e.newest_killmail_at, 0) >= coalesce((select last_killmail_at from characters where id = ?), 0)
             and e.sde_build is (select json_extract(json, '$.build') from kv_cache where key = 'sde:build')
             -- zKillboard's ship list feeds the estimate too: a newer fetch makes it stale.
             and e.computed_at >= coalesce((select updated_at from kv_cache where key = ?), 0)
         )
       on conflict(dedupe_key) do update set attempts = 0, run_at = unixepoch(), last_error = null
         where jobs.attempts >= jobs.max_attempts and jobs.run_at < unixepoch() - 3600`,
      )
      .run(
        `skill-estimate:${id}`,
        JSON.stringify({ id }),
        SKILL_ESTIMATE_PRIORITY,
        SKILL_ESTIMATE_CAP,
        id,
        id,
        `zkill-stats:character:${id}`,
      ),
  );
}

/** Pending zKillboard stats fetches; with more queued, a visit adds none. */
const ZKILL_STATS_CAP = 50;

/**
 * Ask the worker for a character's lifetime PvP record from zKillboard (PewPew tab), at most once
 * a day: the worker stores it under `zkill-stats:character:<id>` in kv_cache. Priority 7 lines it
 * up right behind the killmail backfill (6), which shares zKillboard's one request per second.
 * A job that used up its attempts is revived an hour later.
 */
export function requestZkillStats(id: number): void {
  const key = `zkill-stats:character:${id}`;
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       select 'zkill-stats', ?, ?, 7, unixepoch(), 3, unixepoch()
       where not exists (select 1 from kv_cache where key = ? and updated_at > unixepoch() - 86400)
         and (select count(*) from jobs where type = 'zkill-stats') < ?
       on conflict(dedupe_key) do update set attempts = 0, run_at = unixepoch(), last_error = null
         where jobs.attempts >= jobs.max_attempts and jobs.run_at < unixepoch() - 3600`,
      )
      .run(key, JSON.stringify({ id }), key, ZKILL_STATS_CAP),
  );
}

/** Queued alt scorings; with more waiting, a visit adds none (bots must not flood the queue). */
const ALT_SCORING_CAP = 100;

/**
 * Ask the worker to score the possible alts of a character or the alt clusters of a corporation
 * (kv_cache `alts:<kind>:<id>`). Priority 7: a visitor opened the tab and is waiting. A job that
 * used up its attempts is revived, so one bad run does not stick.
 */
export function requestAltScoring(kind: "character" | "corporation", id: number): void {
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
         select 'alt-scoring', ?, ?, 7, unixepoch(), 3, unixepoch()
         where (select count(*) from jobs where type = 'alt-scoring') < ?
         on conflict(dedupe_key) do update set
           priority = min(jobs.priority, excluded.priority),
           run_at = min(jobs.run_at, excluded.run_at),
           attempts = case when jobs.attempts >= jobs.max_attempts then 0 else jobs.attempts end`,
      )
      .run(`alt-scoring:${kind}:${id}`, JSON.stringify({ kind, id }), ALT_SCORING_CAP),
  );
}

/**
 * Ask the worker for a fresh activity profile of a big corporation or alliance (kv_cache
 * `activity:<kind>:<id>`). Shares the dedupe key with the worker's 6-hourly refresh, so a visit
 * only moves an already queued job forward (priority 8: a visitor is waiting for it).
 */
export function requestActivityProfile(kind: "corporation" | "alliance", id: number): void {
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
         values ('activity-profile', ?, ?, 8, unixepoch(), 3, unixepoch())
         on conflict(dedupe_key) do update set
           priority = min(jobs.priority, excluded.priority),
           run_at = min(jobs.run_at, excluded.run_at),
           attempts = case when jobs.attempts >= jobs.max_attempts then 0 else jobs.attempts end`,
      )
      .run(`activity-profile:${kind}:${id}`, JSON.stringify({ kind, id })),
  );
}

/** Queued name lookups; with more waiting, a click adds none (bots must not flood ESI). */
const NAME_LOOKUP_CAP = 50;

/**
 * Ask the worker to look an exact name up in EVE (search found nobody; kv_cache
 * `name-lookup:<name>`). Priority 5 like a visitor's refresh: someone clicked and is waiting.
 * A job that used up its attempts is revived.
 */
export function requestNameLookup(name: string): void {
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
         select 'lookup-name', ?, ?, 5, unixepoch(), 3, unixepoch()
         where (select count(*) from jobs where type = 'lookup-name') < ?
         on conflict(dedupe_key) do update set
           run_at = min(jobs.run_at, excluded.run_at),
           attempts = case when jobs.attempts >= jobs.max_attempts then 0 else jobs.attempts end`,
      )
      .run(`lookup-name:${name.toLowerCase()}`, JSON.stringify({ name }), NAME_LOOKUP_CAP),
  );
}

/** Queued SSO logins; beyond this a callback queues none (nobody logs in fifty times a second). */
const SSO_VERIFY_CAP = 50;

/**
 * Hand a pilot's EVE SSO login to the worker: it trades the one-time code for tokens and reads the
 * skill points. One attempt only, the code works once and expires within minutes.
 */
export function requestSsoVerify(code: string, state: string): void {
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
         select 'sso-verify', ?, ?, ${URGENT}, unixepoch(), 1, unixepoch()
         where (select count(*) from jobs where type = 'sso-verify') < ?
         on conflict(dedupe_key) do nothing`,
      )
      .run(`sso-verify:${state}`, JSON.stringify({ code, state }), SSO_VERIFY_CAP),
  );
}

/** A linked pilot's skill points are read again on a visit when older than this. */
const VERIFIED_SKILLS_AGE_S = 6 * 3600;

/**
 * Keep a linked pilot's real skill points current: queued on a page view when the last read is
 * older than six hours and the link still works. Pilots without a link queue nothing.
 */
export function requestVerifiedSkills(id: number): void {
  enqueue(() =>
    getDb()
      .$client.prepare(
        `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
         select 'verified-skills', ?, ?, 7, unixepoch(), 3, unixepoch()
         where exists (select 1 from character_skill_points
                       where character_id = ? and revoked_at is null and fetched_at < unixepoch() - ?)
         on conflict(dedupe_key) do update set attempts = 0, run_at = unixepoch(), last_error = null
           where jobs.attempts >= jobs.max_attempts and jobs.run_at < unixepoch() - 3600`,
      )
      .run(`verified-skills:${id}`, JSON.stringify({ id }), id, VERIFIED_SKILLS_AGE_S),
  );
}
