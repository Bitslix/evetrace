import { type Db, kvCache } from "@evetrace/db";
import { eq } from "drizzle-orm";

export function kvGet<T>(db: Db, key: string): T | undefined {
  const row = db.select().from(kvCache).where(eq(kvCache.key, key)).get();
  return row ? (JSON.parse(row.json) as T) : undefined;
}

export function kvSet(db: Db, key: string, value: unknown): void {
  const json = JSON.stringify(value);
  const updatedAt = new Date();
  db.insert(kvCache)
    .values({ key, json, updatedAt })
    .onConflictDoUpdate({ target: kvCache.key, set: { json, updatedAt } })
    .run();
}
