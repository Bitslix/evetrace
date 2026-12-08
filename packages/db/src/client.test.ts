import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "./client";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempDb() {
  const dir = mkdtempSync(join(tmpdir(), "evetrace-db-"));
  dirs.push(dir);
  return join(dir, "test.db");
}

describe("openDb", () => {
  it("runs transactions as BEGIN IMMEDIATE, holding the write lock from the start", () => {
    const path = tempDb();
    const db = openDb({ url: `file:${path}` });
    db.$client.exec("create table t (x integer)");
    const other = new Database(path);
    other.pragma("busy_timeout = 0");

    let lockedOut = false;
    db.$client.transaction(() => {
      db.$client.prepare("select count(*) from t").get(); // read only, so far
      try {
        other.exec("BEGIN IMMEDIATE");
        other.exec("ROLLBACK");
      } catch (err) {
        lockedOut = (err as { code?: string }).code === "SQLITE_BUSY";
      }
      db.$client.prepare("insert into t values (1)").run();
    })();

    expect(lockedOut).toBe(true);
    expect(other.prepare("select count(*) n from t").get()).toEqual({ n: 1 });
    other.close();
    db.$client.close();
  });

  it("keeps nested transactions working (savepoints)", () => {
    const db = openDb({ url: `file:${tempDb()}` });
    db.$client.exec("create table t (x integer)");
    const inner = db.$client.transaction(() => {
      db.$client.prepare("insert into t values (2)").run();
      throw new Error("undo inner");
    });
    db.$client.transaction(() => {
      db.$client.prepare("insert into t values (1)").run();
      expect(() => inner()).toThrow("undo inner");
    })();
    expect(db.$client.prepare("select x from t").all()).toEqual([{ x: 1 }]);
    db.$client.close();
  });
});
