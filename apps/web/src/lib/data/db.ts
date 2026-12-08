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
 * Ask the worker to fetch an entity now (unknown id opened in the browser).
 * Deduplicated per entity; priority 5 jumps ahead of all sweeps.
 */
export function requestRefresh(kind: Kind, id: number): void {
  const type = `refresh-${kind}`;
  getDb()
    .$client.prepare(
      `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       values (?, ?, ?, 5, unixepoch(), 3, unixepoch())
       on conflict(dedupe_key) do update set priority = min(jobs.priority, 5)`,
    )
    .run(type, `${type}:${id}`, JSON.stringify({ id }));
}

export { entityExists, ftsQuery, idByName } from "./lookup";

/**
 * Ask the worker to pull the latest killmails of an entity from zKillboard, so "last activity"
 * also covers pilots the live feed has not seen yet. At most once a day per entity: the worker
 * records each run under `killmail-backfill:<kind>:<id>` in kv_cache.
 */
export function requestKillmailBackfill(kind: Kind, id: number): void {
  const key = `killmail-backfill:${kind}:${id}`;
  getDb()
    .$client.prepare(
      `insert into jobs (type, dedupe_key, payload, priority, run_at, max_attempts, created_at)
       select 'killmail-backfill', ?, ?, 6, unixepoch(), 2, unixepoch()
       where not exists (select 1 from kv_cache where key = ? and updated_at > unixepoch() - 86400)
       on conflict(dedupe_key) do nothing`,
    )
    .run(key, JSON.stringify({ kind, id }), key);
}
