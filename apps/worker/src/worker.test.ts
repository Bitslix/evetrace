import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Db, openDb, runMigrations } from "@evetrace/db";
import type { EsiClient } from "@evetrace/esi";
import { DOOMHEIM_CORP_ID } from "@evetrace/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { JobContext } from "./context";
import type { JobDefinition } from "./jobs/types";
import { ensureEntities } from "./lib/entities";
import { JobQueue } from "./queue";
import { Runner } from "./runner";
import { applyAffiliations, tierFor } from "./services/characters";
import { ingestKillmail } from "./services/killmails";

let dir: string;
let db: Db;
let ctx: JobContext;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "evetrace-test-"));
  db = openDb({ url: `file:${join(dir, "test.db")}` });
  runMigrations(db);
  ctx = { db, esi: {} as EsiClient, queue: new JobQueue(db), log: () => {}, isDev: true };
});

afterEach(() => {
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

const char = (id: number) =>
  db.$client.prepare(`select * from characters where id = ?`).get(id) as Record<string, number | null>;
const changes = (id: number) =>
  db.$client
    .prepare(`select field, old_value, new_value from entity_changes where entity_id = ? order by id`)
    .all(id) as { field: string; old_value: string | null; new_value: string | null }[];

describe("applyAffiliations (port of update_characters_by_affiliation_5yr.js)", () => {
  it("first check fills affiliation without logging a change", () => {
    ensureEntities(db, "character", [90000001]);
    applyAffiliations(ctx, [{ character_id: 90000001, corporation_id: 98000001, alliance_id: 99000001 }]);
    expect(char(90000001).corporation_id).toBe(98000001);
    expect(char(90000001).alliance_id).toBe(99000001);
    expect(changes(90000001)).toHaveLength(0);
    expect(char(90000001).last_affiliation_check).not.toBeNull();
  });

  it("a corp move logs the change, marks history stale and makes the char hot", () => {
    ensureEntities(db, "character", [90000002]);
    applyAffiliations(ctx, [{ character_id: 90000002, corporation_id: 98000001 }]);
    db.$client
      .prepare(`update characters set history_stale = 0, priority_tier = 2 where id = ?`)
      .run(90000002);

    const r = applyAffiliations(ctx, [{ character_id: 90000002, corporation_id: 98000002 }]);
    expect(r.moved).toBe(1);
    expect(char(90000002).history_stale).toBe(1);
    expect(char(90000002).priority_tier).toBe(0);
    expect(changes(90000002)).toEqual([
      { field: "corporation", old_value: "98000001", new_value: "98000002" },
    ]);
    const recalc = db.$client.prepare(`select id from corporations where needs_recalc = 1 order by id`).all();
    expect(recalc).toEqual([{ id: 98000001 }, { id: 98000002 }]);
  });

  it("Doomheim marks the character biomassed", () => {
    ensureEntities(db, "character", [90000003]);
    db.$client
      .prepare(`update characters set name = 'X', corporation_id = 98000001 where id = ?`)
      .run(90000003);
    const r = applyAffiliations(ctx, [{ character_id: 90000003, corporation_id: DOOMHEIM_CORP_ID }]);
    expect(r.biomassed).toBe(1);
    expect(char(90000003).is_biomassed).toBe(1);
    expect(char(90000003).corporation_id).toBe(DOOMHEIM_CORP_ID);
    expect(changes(90000003)[0]?.field).toBe("biomassed");
  });

  it("a character first seen in Doomheim is marked, not reported as biomassed now", () => {
    ensureEntities(db, "character", [90000005]);
    db.$client.prepare(`update characters set name = 'Long Gone' where id = ?`).run(90000005);
    applyAffiliations(ctx, [{ character_id: 90000005, corporation_id: DOOMHEIM_CORP_ID }]);
    expect(char(90000005).is_biomassed).toBe(1);
    expect(char(90000005).history_stale).toBe(1);
    expect(changes(90000005)).toEqual([]);
  });

  it("self-heals a history that doesn't end in the current corp", () => {
    ensureEntities(db, "character", [90000004]);
    applyAffiliations(ctx, [{ character_id: 90000004, corporation_id: 98000001 }]);
    db.$client.prepare(`update characters set history_stale = 0 where id = ?`).run(90000004);
    db.$client
      .prepare(
        `insert into char_corp_history (record_id, character_id, corporation_id, start_date) values (1, ?, ?, 0)`,
      )
      .run(90000004, 98000009);
    applyAffiliations(ctx, [{ character_id: 90000004, corporation_id: 98000001 }]);
    expect(char(90000004).history_stale).toBe(1);
  });
});

describe("tierFor", () => {
  const now = Math.floor(Date.now() / 1000);
  it("ranks recent movers hot and old biomassed chars dormant", () => {
    expect(tierFor({ is_biomassed: 0, last_employment_change: now - 3600, last_killmail_at: null })).toBe(0);
    expect(
      tierFor({ is_biomassed: 0, last_employment_change: now - 200 * 86400, last_killmail_at: now }),
    ).toBe(1);
    expect(
      tierFor({ is_biomassed: 0, last_employment_change: now - 400 * 86400, last_killmail_at: null }),
    ).toBe(2);
    expect(tierFor({ is_biomassed: 1, last_employment_change: now, last_killmail_at: now })).toBe(3);
  });
});

describe("ingestKillmail", () => {
  const km = {
    killmail_id: 1,
    killmail_time: "2026-12-06T19:30:00Z", // Sunday 19:00 UTC
    solar_system_id: 30000142,
    victim: { character_id: 90000010, corporation_id: 98000010, ship_type_id: 587, damage_taken: 500 },
    attackers: [
      {
        character_id: 90000011,
        corporation_id: 98000011,
        alliance_id: 99000011,
        final_blow: true,
        damage_done: 300,
      },
      { character_id: 90000012, corporation_id: 98000011, alliance_id: 99000011, damage_done: 200 },
      { corporation_id: 1000125, damage_done: 0 }, // NPC
    ],
  };

  it("stores participants, discovers entities and aggregates activity once", () => {
    const first = ingestKillmail(db, km, { hash: "h", totalValue: 1_000_000 });
    expect(first.inserted).toBe(true);
    expect(first.newCharacters.sort()).toEqual([90000010, 90000011, 90000012]);
    expect(ingestKillmail(db, km, { hash: "h", totalValue: 1_000_000 }).inserted).toBe(false);

    const parts = db.$client.prepare(`select count(*) n from killmail_participants`).get() as { n: number };
    expect(parts.n).toBe(4);
    const hourly = db.$client
      .prepare(`select weekday, hour, kills, losses from activity_hourly where character_id = ?`)
      .all(90000011);
    expect(hourly).toEqual([{ weekday: 0, hour: 19, kills: 1, losses: 0 }]);
    const loss = db.$client
      .prepare(`select losses, isk_lost from activity_monthly where character_id = ?`)
      .get(90000010) as { losses: number; isk_lost: number };
    expect(loss).toEqual({ losses: 1, isk_lost: 1_000_000 });
    const pair = db.$client.prepare(`select char_a, char_b, shared_kills from copilot_pairs`).all();
    expect(pair).toEqual([{ char_a: 90000011, char_b: 90000012, shared_kills: 1 }]);
    expect(char(90000011).priority_tier).toBe(1);
  });
});

describe("JobQueue", () => {
  it("dedupes pending jobs, claims by priority and backs off on failure", () => {
    const q = new JobQueue(db);
    q.enqueue("x", { a: 1 }, { dedupeKey: "k", priority: 50 });
    q.enqueue("x", { a: 1 }, { dedupeKey: "k", priority: 10 });
    q.enqueue("x", { a: 2 }, { priority: 20 });
    const claimed = q.claim("x", 5);
    expect(claimed.map((j) => j.payload)).toEqual([{ a: 1 }, { a: 2 }]);
    expect(q.claim("x", 5)).toHaveLength(0); // locked

    const [first, second] = claimed;
    if (!first || !second) throw new Error("expected two jobs");
    q.complete(first.id);
    q.fail(second, new Error("boom"));
    expect(q.claim("x", 5)).toHaveLength(0); // backoff: run_at in the future
    const row = db.$client.prepare(`select last_error, attempts from jobs where id = ?`).get(second.id);
    expect(row).toEqual({ last_error: "boom", attempts: 1 });
  });

  it("revives a job that used up its attempts when it is enqueued again", () => {
    const q = new JobQueue(db);
    q.enqueue("feed", {}, { dedupeKey: "schedule:feed", maxAttempts: 1 });
    const [job] = q.claim("feed", 1);
    if (!job) throw new Error("expected a job");
    q.fail(job, new Error("HTTP 429"), 0);
    expect(q.claim("feed", 1)).toHaveLength(0); // exhausted
    q.enqueue("feed", {}, { dedupeKey: "schedule:feed" }); // next cron tick
    expect(q.claim("feed", 1)).toHaveLength(1);
  });
});

describe("Runner", () => {
  it("holds slots back for visitor fetches while long jobs fill the rest", async () => {
    const gates: (() => void)[] = [];
    const running = { slow: 0, page: 0 };
    const hold = (kind: keyof typeof running) => async () => {
      running[kind]++;
      await new Promise<void>((r) => gates.push(r));
      running[kind]--;
    };
    const defs: JobDefinition[] = [
      { type: "page", concurrency: 5, urgent: true, run: hold("page") },
      { type: "slow", concurrency: 10, run: hold("slow") },
    ];
    for (let i = 0; i < 10; i++) ctx.queue.enqueue("slow", { i });
    const runner = new Runner(ctx, defs, 4, 2);
    const loop = runner.loop();
    const tick = () => new Promise((r) => setTimeout(r, 120));
    await tick();
    expect(running).toEqual({ slow: 2, page: 0 }); // 4 slots, 2 held back

    ctx.queue.enqueue("page", { id: 1 });
    ctx.queue.enqueue("page", { id: 2 });
    ctx.queue.enqueue("page", { id: 3 });
    await new Promise((r) => setTimeout(r, 700)); // an idle loop polls every 500 ms
    expect(running).toEqual({ slow: 2, page: 2 }); // visitors get the held-back slots at once

    runner.stop();
    for (const open of gates.splice(0)) open();
    await tick();
    for (const open of gates.splice(0)) open();
    await loop;
  });
});
