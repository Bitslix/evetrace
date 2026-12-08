import Database from "better-sqlite3";
import { type BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { loadRootEnv, migrationsDir, resolveDatabasePath } from "./paths";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

export interface OpenOptions {
  url?: string;
  readonly?: boolean;
}

const mmapBytes = () => {
  const mb = Number(process.env.SQLITE_MMAP_MB ?? 1024);
  return Number.isFinite(mb) && mb >= 0 ? Math.floor(mb * 1024 * 1024) : 0;
};

/**
 * Open the SQLite database with sane pragmas:
 * WAL lets the web app read while the worker writes; busy_timeout absorbs short write locks.
 */
export function openDb(opts: OpenOptions = {}): Db {
  loadRootEnv();
  const path = resolveDatabasePath(opts.url);
  const sqlite = new Database(path, {
    readonly: opts.readonly ?? false,
    fileMustExist: opts.readonly ?? false,
  });
  if (!opts.readonly) {
    sqlite.pragma("journal_mode = WAL");
    sqlite.pragma("synchronous = NORMAL");
  }
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("cache_size = -64000");
  sqlite.pragma("temp_store = MEMORY");
  // Read pages straight from the OS page cache instead of copying them through SQLite's buffer.
  // Address space only, not RAM: the OS keeps what is hot. Override with SQLITE_MMAP_MB (0 = off).
  sqlite.pragma(`mmap_size = ${mmapBytes()}`);
  // Transactions take the write lock up front (BEGIN IMMEDIATE), so busy_timeout applies to them.
  // A deferred transaction that reads first and then writes fails at once with SQLITE_BUSY when the
  // other process (the web app enqueueing a job) committed in between; waiting cannot fix that.
  const deferred = sqlite.transaction.bind(sqlite);
  sqlite.transaction = ((fn) => deferred(fn).immediate) as typeof sqlite.transaction;
  return drizzle(sqlite, { schema }) as Db;
}

export function runMigrations(db: Db): void {
  migrate(db, { migrationsFolder: migrationsDir() });
}

/** Process-wide singleton (used by the web app's server components; survives dev HMR). */
export function getDb(): Db {
  const g = globalThis as unknown as { __evetraceDb?: Db };
  if (!g.__evetraceDb) g.__evetraceDb = openDb();
  return g.__evetraceDb;
}
