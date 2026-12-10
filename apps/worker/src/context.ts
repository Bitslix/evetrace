import { type Db, esiEtags, loadRootEnv, openDb, runMigrations } from "@evetrace/db";
import { EsiClient, type EtagStore } from "@evetrace/esi";
import { eq } from "drizzle-orm";
import { JobQueue } from "./queue";

export type Logger = (msg: string) => void;

export interface JobContext {
  db: Db;
  esi: EsiClient;
  queue: JobQueue;
  log: Logger;
  isDev: boolean;
}

function dbEtagStore(db: Db): EtagStore {
  return {
    get(url) {
      return db.select({ etag: esiEtags.etag }).from(esiEtags).where(eq(esiEtags.url, url)).get()?.etag;
    },
    set(url, etag, expiresAt) {
      const updatedAt = new Date();
      db.insert(esiEtags)
        .values({ url, etag, expiresAt, updatedAt })
        .onConflictDoUpdate({ target: esiEtags.url, set: { etag, expiresAt, updatedAt } })
        .run();
    },
  };
}

export function createContext(): JobContext {
  loadRootEnv();
  // Worker-only secrets (EVE SSO); Docker Compose passes the same file to the worker container.
  loadRootEnv(".env.worker");
  const userAgent = process.env.USER_AGENT;
  if (!userAgent) throw new Error("USER_AGENT is not set (see .env.example) – ESI requires a contact.");

  const db = openDb();
  runMigrations(db);

  const log: Logger = (msg) => console.log(`${new Date().toISOString()} ${msg}`);
  const esi = new EsiClient({
    userAgent,
    baseUrl: process.env.ESI_BASE_URL,
    compatibilityDate: process.env.ESI_COMPATIBILITY_DATE,
    etagStore: dbEtagStore(db),
    maxInFlight: Number(process.env.ESI_MAX_INFLIGHT ?? 20),
    log,
  });

  return { db, esi, queue: new JobQueue(db), log, isDev: process.env.NODE_ENV !== "production" };
}
