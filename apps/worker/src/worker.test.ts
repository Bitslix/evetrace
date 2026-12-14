import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Db, openDb, runMigrations } from "@evetrace/db";
import type { EsiClient } from "@evetrace/esi";
import { DOOMHEIM_CORP_ID, lookupName, nameLookupKey } from "@evetrace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JobContext } from "./context";
import { refreshCharacterJob } from "./jobs/character-jobs";
import { integritySweep } from "./jobs/integrity-sweep";
import { nameNew } from "./jobs/killmail-backfill";
import { pruneKillmailFeed, readFeed } from "./jobs/killmail-feed";
import { lookupNameJob } from "./jobs/lookup-name";
import { discoverNewCharacters } from "./jobs/periodic-jobs";
import { skillEstimate } from "./jobs/skill-estimate";
import { JobDeferredError, type JobDefinition } from "./jobs/types";
import { zkillStats, zkillStatsKey } from "./jobs/zkill-stats";
import { ensureEntities } from "./lib/entities";
import { configureHost } from "./lib/host-gate";
import { kvGet, kvSet } from "./lib/kv";
import { JobQueue } from "./queue";
import { Runner } from "./runner";
import { applyAffiliations, refreshCharacter, tierFor } from "./services/characters";
import { refreshCorporation } from "./services/corporations";
import { ingestKillmail } from "./services/killmails";
import { resetSkillDataCache } from "./services/skill-estimate";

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

  it("keeps the victim's fitted modules on the killmail, not cargo or drones", () => {
    const fitted = {
      ...km,
      killmail_id: 2,
      victim: {
        ...km.victim,
        items: [
          { item_type_id: 3082, flag: 27 }, // high slot
          { item_type_id: 2048, flag: 19 }, // mid slot
          { item_type_id: 3082, flag: 28 }, // same module twice
          { item_type_id: 2873, flag: 5 }, // cargo
          { item_type_id: 2486, flag: 87 }, // drone bay
          { item_type_id: 31_000, flag: 92 }, // rig
        ],
      },
    };
    ingestKillmail(db, fitted, { hash: "h2" });
    const storedFit = () => db.$client.prepare(`select victim_fit from killmails where id = 2`).get();
    expect(storedFit()).toEqual({ victim_fit: "2048,3082,31000" });

    // Stored before fits were recorded: seeing it again fills the fit in.
    db.$client.prepare(`update killmails set victim_fit = null where id = 2`).run();
    expect(ingestKillmail(db, fitted, { hash: "h2" }).inserted).toBe(false);
    expect(storedFit()).toEqual({ victim_fit: "2048,3082,31000" });
  });
});

describe("skill-estimate", () => {
  const X = 90000020;
  const victim = (shipTypeId: number) => ({
    character_id: X,
    corporation_id: 98000020,
    ship_type_id: shipTypeId,
  });
  const other = { character_id: 90000021, corporation_id: 98000021, ship_type_id: 587, final_blow: true };
  let esiCalls: number;

  beforeEach(() => {
    resetSkillDataCache();
    esiCalls = 0;
    ctx.esi = {
      killmail: async (id: number) => {
        esiCalls++;
        return {
          ok: true,
          status: 200,
          data: {
            killmail_id: id,
            killmail_time: "2026-12-03T10:00:00Z",
            solar_system_id: 30000142,
            victim: { ...victim(587), items: [{ item_type_id: 99_999, flag: 12 }] },
            attackers: [other],
          },
        };
      },
    } as unknown as EsiClient;
    const c = db.$client;
    c.exec(`insert into sde_groups (id, category_id, name) values (1, 6, 'Frigate'), (2, 16, 'Gunnery')`);
    c.exec(`insert into sde_types (id, group_id, name) values (587, 1, 'Rifter'), (3082, 1, 'Gun'),
      (2873, 1, 'Ammo'), (3329, 2, 'Minmatar Frigate'), (3300, 2, 'Gunnery'), (3319, 2, 'Missiles')`);
    c.exec(`insert into sde_type_skills (type_id, skill_id, level) values
      (587, 3329, 1), (3082, 3300, 2), (2873, 3319, 3), (3329, 3300, 1)`);
    c.exec(`insert into sde_skill_ranks (skill_id, rank) values (3329, 2), (3300, 1), (3319, 1)`);
    // A type neither the SDE nor EVE Ref knows (cached 404, so no network in tests).
    kvSet(db, "everef:type:99999", { missing: true });

    // 1: loss with a fit recorded at ingest; 2: a kill (ship + weapon); 3: an old loss without fit.
    ingestKillmail(
      db,
      {
        killmail_id: 11,
        killmail_time: "2026-12-05T10:00:00Z",
        solar_system_id: 30000142,
        victim: {
          ...victim(587),
          items: [
            { item_type_id: 3082, flag: 27 },
            { item_type_id: 2873, flag: 5 },
          ],
        },
        attackers: [other],
      },
      { hash: "a" },
    );
    ingestKillmail(
      db,
      {
        killmail_id: 12,
        killmail_time: "2026-12-04T10:00:00Z",
        solar_system_id: 30000142,
        victim: { character_id: 90000021, corporation_id: 98000021, ship_type_id: 587 },
        attackers: [{ ...victim(587), weapon_type_id: 2873, final_blow: true }],
      },
      { hash: "b" },
    );
    ingestKillmail(
      db,
      {
        killmail_id: 13,
        killmail_time: "2026-12-03T10:00:00Z",
        solar_system_id: 30000142,
        victim: victim(587),
        attackers: [other],
      },
      { hash: "c" },
    );
    c.prepare(`update killmails set victim_fit = null where id = 13`).run();
  });

  const estimate = () =>
    db.$client.prepare(`select * from character_skill_estimates where character_id = ?`).get(X) as Record<
      string,
      number | null
    >;

  it("sums the required skills with prerequisites and fetches a missing fit once", async () => {
    await skillEstimate.run({ id: X }, ctx);
    expect(esiCalls).toBe(1); // only killmail 13
    // 3329 L1 (rank 2) + 3300 L2 + 3319 L3 = 500 + 1415 + 8000
    expect(estimate()).toMatchObject({
      min_sp: 9915,
      skill_count: 3,
      killmails_used: 3,
      top_type_id: 2873,
      unknown_types: 1,
    });
    expect(db.$client.prepare(`select victim_fit from killmails where id = 13`).get()).toEqual({
      victim_fit: "99999",
    });

    await skillEstimate.run({ id: X }, ctx);
    expect(esiCalls).toBe(1);
  });

  it("adds the ships zKillboard lists the pilot flying, lifetime", async () => {
    const c = db.$client;
    c.exec(`insert into sde_types (id, group_id, name) values (4000, 1, 'Big Ship')`);
    c.exec(`insert into sde_type_skills (type_id, skill_id, level) values (4000, 3319, 5)`);
    // 587 is on our killmails already; only 4000 is new.
    kvSet(db, `zkill-stats:character:${X}`, {
      at: 1,
      stats: {
        ships: [
          { typeId: 587, kills: 40 },
          { typeId: 4000, kills: 3 },
        ],
      },
    });
    await skillEstimate.run({ id: X }, ctx);
    // Missiles to 5 instead of 3: 9915 - 8000 + 256000
    expect(estimate()).toMatchObject({
      min_sp: 257915,
      killmails_used: 3,
      zkill_ship_types: 1,
      top_type_id: 4000,
    });
  });

  it("still estimates a pilot whose last killmails are years old", async () => {
    // A pilot whose killmails are all years old still gets an estimate.
    const Y = 90000030;
    const old = (killmailId: number, time: string) =>
      ingestKillmail(
        db,
        {
          killmail_id: killmailId,
          killmail_time: time,
          solar_system_id: 30000142,
          victim: { character_id: Y, corporation_id: 98000030, ship_type_id: 587, items: [] },
          attackers: [other],
        },
        { hash: `y${killmailId}` },
      );
    old(21, "2018-06-01T10:00:00Z");
    old(22, "2017-09-01T10:00:00Z");
    old(23, "2016-01-01T10:00:00Z");
    await skillEstimate.run({ id: Y }, ctx);
    const row = db.$client
      .prepare(`select min_sp, killmails_used from character_skill_estimates where character_id = ?`)
      .get(Y);
    // Every stored killmail counts. Rifter: Minmatar Frigate 1 (rank 2) + its prerequisite Gunnery 1
    expect(row).toEqual({ min_sp: 750, killmails_used: 3 });
  });

  it("waits for a pending killmail backfill or zKillboard fetch, but not for an exhausted one", async () => {
    ctx.queue.enqueue(
      "killmail-backfill",
      {},
      { dedupeKey: `killmail-backfill:character:${X}`, maxAttempts: 2 },
    );
    ctx.queue.enqueue("zkill-stats", {}, { dedupeKey: `zkill-stats:character:${X}`, maxAttempts: 2 });
    await expect(skillEstimate.run({ id: X }, ctx)).rejects.toBeInstanceOf(JobDeferredError);
    db.$client.prepare(`update jobs set attempts = max_attempts where type = 'killmail-backfill'`).run();
    await expect(skillEstimate.run({ id: X }, ctx)).rejects.toBeInstanceOf(JobDeferredError);
    db.$client.prepare(`update jobs set attempts = max_attempts`).run();
    await skillEstimate.run({ id: X }, ctx);
    expect(estimate()?.min_sp).toBe(9915);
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

describe("zkill-stats", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown) => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });
    return urls;
  };
  const stored = (id: number) =>
    JSON.parse(
      (
        db.$client.prepare(`select json from kv_cache where key = ?`).get(zkillStatsKey(id)) as {
          json: string;
        }
      ).json,
    );

  it("stores the trimmed lifetime record", async () => {
    const urls = answer({
      shipsDestroyed: 30,
      shipsLost: 4,
      labels: { "loc:lowsec": { shipsDestroyed: 30, shipsLost: 4 } },
      topLists: [{ big: "x".repeat(1000) }],
    });
    await zkillStats.run({ id: 90000030 }, ctx);
    expect(urls).toEqual(["https://zkillboard.com/api/stats/characterID/90000030/"]);
    const { stats, at } = stored(90000030);
    expect(at).toBeGreaterThan(0);
    expect(stats.totals).toMatchObject({ shipsDestroyed: 30, shipsLost: 4 });
    expect(stats.labels.alltime["loc:lowsec"]).toEqual({ d: 30, l: 4 });
    expect(stats.topLists).toBeUndefined();
  });

  it("records 'no record' for a pilot zKillboard has nothing on", async () => {
    answer({ error: "Invalid type or id" });
    await zkillStats.run({ id: 90000031 }, ctx);
    expect(stored(90000031).stats).toBeNull();
  });
});

describe("character details", () => {
  const details = {
    name: "New Pilot",
    birthday: "2026-12-11T15:38:00Z",
    gender: "female",
    race_id: 1,
    bloodline_id: 1,
    corporation_id: 1_000_169,
    security_status: 0,
  };
  const ok = { ok: true as const, status: 200 as const, data: details };
  const notModified = { ok: false as const, status: 304, notModified: true };

  it("a 304 with nothing stored asks once more without the ETag", async () => {
    ensureEntities(db, "character", [2_124_914_370]);
    db.$client
      .prepare(`update characters set name = 'New Pilot', last_esi_update = 1 where id = ?`)
      .run(2_124_914_370);
    const calls: boolean[] = [];
    ctx.esi = {
      character: async (_id: number, useEtag = true) => {
        calls.push(useEtag);
        return useEtag ? notModified : ok;
      },
    } as unknown as EsiClient;

    await refreshCharacter(ctx, 2_124_914_370);

    expect(calls).toEqual([true, false]);
    expect(char(2_124_914_370).birthday).toBe(Date.parse(details.birthday) / 1000);
    expect(char(2_124_914_370).security_status).toBe(0);
    expect(changes(2_124_914_370)).toHaveLength(0);
  });

  it("a 304 for a corp with nothing stored asks once more without the ETag", async () => {
    ensureEntities(db, "corporation", [98_000_300]);
    db.$client.prepare(`update corporations set last_esi_update = 1 where id = 98000300`).run();
    const calls: boolean[] = [];
    ctx.esi = {
      corporation: async (_id: number, useEtag = true) => {
        calls.push(useEtag);
        return useEtag
          ? notModified
          : {
              ok: true,
              status: 200,
              data: {
                name: "Late Corp",
                ticker: "LATE",
                member_count: 3,
                ceo_id: 1,
                creator_id: 1,
                tax_rate: 0.1,
              },
            };
      },
      corporationAllianceHistory: async () => ({ ok: true, status: 200, data: [] }),
    } as unknown as EsiClient;

    await refreshCorporation(ctx, 98_000_300);

    expect(calls).toEqual([true, false]);
    expect(db.$client.prepare(`select name, ticker from corporations where id = 98000300`).get()).toEqual({
      name: "Late Corp",
      ticker: "LATE",
    });
  });

  it("a 304 for stored details only marks the check", async () => {
    ensureEntities(db, "character", [2_124_914_371]);
    db.$client
      .prepare(`update characters set name = 'Old Pilot', birthday = 100, last_esi_update = 1 where id = ?`)
      .run(2_124_914_371);
    let calls = 0;
    ctx.esi = {
      character: async () => {
        calls++;
        return notModified;
      },
    } as unknown as EsiClient;

    await refreshCharacter(ctx, 2_124_914_371);

    expect(calls).toBe(1);
    expect(char(2_124_914_371).birthday).toBe(100);
    expect(char(2_124_914_371).last_esi_update).toBeGreaterThan(1);
  });

  it("refresh-character fetches a new corp at once and names the corps of the history", async () => {
    const corpCalls: number[] = [];
    ctx.esi = {
      character: async () => ok,
      characterCorpHistory: async () => ({
        ok: true,
        status: 200,
        data: [
          { corporation_id: 98_000_010, record_id: 1, start_date: "2016-11-25T10:00:00Z" },
          { corporation_id: 98_501_267, record_id: 2, start_date: "2020-06-01T10:00:00Z" },
        ],
      }),
      corporation: async (id: number) => {
        corpCalls.push(id);
        return {
          ok: true,
          status: 200,
          data: {
            name: "Total Information Awareness",
            ticker: "TIA4U",
            member_count: 17,
            ceo_id: 1,
            creator_id: 1,
            tax_rate: 0.1,
          },
        };
      },
      corporationAllianceHistory: async () => ({ ok: true, status: 200, data: [] }),
      names: async (ids: number[]) => ({
        ok: true,
        status: 200,
        data: ids.map((id) => ({ id, name: `Corp ${id}`, category: "corporation" })),
      }),
    } as unknown as EsiClient;
    const id = 2_124_914_372;
    ensureEntities(db, "character", [id]);
    db.$client.prepare(`update characters set corporation_id = 98501267 where id = ?`).run(id);

    await refreshCharacterJob.run({ id }, ctx);

    const corp = (x: number) =>
      db.$client.prepare(`select name, ticker, last_esi_update from corporations where id = ?`).get(x) as {
        name: string | null;
        ticker: string | null;
        last_esi_update: number | null;
      };
    expect(corpCalls).toEqual([98_501_267]);
    expect(corp(98_501_267)).toMatchObject({ name: "Total Information Awareness", ticker: "TIA4U" });
    expect(corp(98_501_267).last_esi_update).not.toBeNull();
    expect(corp(98_000_010).name).toBe("Corp 98000010");
  });

  it("a killmail pull names the pilots and corps it brought in, not older unnamed ones", async () => {
    ensureEntities(db, "character", [90_000_100]);
    db.$client.prepare(`update characters set created_at = 1 where id = 90000100`).run();
    const since = Math.floor(Date.now() / 1000);
    ensureEntities(db, "character", [2_113_663_190]);
    ensureEntities(db, "corporation", [98_501_268]);
    const asked: number[] = [];
    ctx.esi = {
      names: async (ids: number[]) => {
        asked.push(...ids);
        return {
          ok: true,
          status: 200,
          data: ids.map((id) => ({
            id,
            name: `Name ${id}`,
            category: id < 99_000_000 ? "corporation" : "character",
          })),
        };
      },
    } as unknown as EsiClient;

    await nameNew(ctx, since);

    expect(asked).toEqual([2_113_663_190, 98_501_268]);
    expect(char(2_113_663_190).name).toBe("Name 2113663190");
    expect(char(90_000_100).name).toBeNull();
  });

  it("integrity-sweep hands rows marked fetched but empty back to the sweeps", async () => {
    ensureEntities(db, "character", [90_000_200, 90_000_201, 90_000_202, 90_000_203]);
    ensureEntities(db, "corporation", [98_000_200, 98_000_201]);
    const set = db.$client.prepare(
      `update characters set name = ?, birthday = ?, is_biomassed = ?, last_esi_update = 5 where id = ?`,
    );
    set.run("Fine Pilot", 100, 0, 90_000_200);
    set.run("Empty Pilot", null, 0, 90_000_201); // fetched, but no details stored
    set.run("Character 90000202", null, 0, 90_000_202); // placeholder name, never fetched since
    set.run("Character 90000203", null, 1, 90_000_203); // deleted: stays as it is
    db.$client
      .prepare(`update corporations set name = 'Ok', ticker = 'OK', last_esi_update = 5 where id = 98000200`)
      .run();
    db.$client
      .prepare(`update corporations set name = 'No Ticker', last_esi_update = 5 where id = 98000201`)
      .run();
    const logs: string[] = [];
    ctx.log = (m) => void logs.push(m);

    await integritySweep.run({}, ctx);

    const fetched = (table: string, id: number) =>
      (
        db.$client.prepare(`select last_esi_update u from ${table} where id = ?`).get(id) as {
          u: number | null;
        }
      ).u;
    expect(fetched("characters", 90_000_200)).toBe(5);
    expect(fetched("characters", 90_000_201)).toBeNull();
    expect(fetched("characters", 90_000_202)).toBeNull();
    expect(fetched("characters", 90_000_203)).toBe(5);
    expect(fetched("corporations", 98_000_200)).toBe(5);
    expect(fetched("corporations", 98_000_201)).toBeNull();
    expect(logs[0]).toContain("chars=2 corps=1 alliances=0");
  });

  it("discover-new-characters stores the details of the id it probed", async () => {
    kvSet(db, "discover:max-char-id", { maxId: 2_124_914_000 });
    let probed = 0;
    ctx.esi = {
      pauseRemainingMs: 0,
      character: async (id: number) => {
        probed = id;
        return ok;
      },
    } as unknown as EsiClient;

    await discoverNewCharacters.run({}, ctx);

    expect(probed).toBeGreaterThan(2_124_914_000);
    expect(char(probed).name).toBe("New Pilot");
    expect(char(probed).birthday).toBe(Date.parse(details.birthday) / 1000);
    expect(char(probed).corporation_id).toBe(1_000_169);
    expect(char(probed).last_esi_update).not.toBeNull();
    // The ids between stay empty for the character sweep.
    expect(char(2_124_914_001).last_esi_update).toBeNull();
  });
});

describe("lookup-name", () => {
  const ok = <T>(data: T) => ({ ok: true as const, status: 200 as const, data });
  const stored = (name: string) =>
    JSON.parse(
      (
        db.$client.prepare(`select json from kv_cache where key = ?`).get(nameLookupKey(name)) as {
          json: string;
        }
      ).json,
    );

  it("accepts EVE names and rejects the rest", () => {
    expect(lookupName("  Some   Pilot ")).toBe("Some Pilot");
    expect(lookupName("O'Neil-Smith Jr.")).toBe("O'Neil-Smith Jr.");
    expect(lookupName("ab")).toBeNull();
    expect(lookupName("x".repeat(51))).toBeNull();
    expect(lookupName("drop table;")).toBeNull();
  });

  it("stores a found pilot right away and queues a refresh for a corp by the same name", async () => {
    ctx.esi = {
      ids: async () =>
        ok({
          characters: [{ id: 2_123_000_001, name: "Fresh Pilot" }],
          corporations: [{ id: 98_700_001, name: "Fresh Pilot" }],
        }),
      character: async () =>
        ok({
          name: "Fresh Pilot",
          birthday: "2026-12-05T10:00:00Z",
          gender: "female",
          race_id: 1,
          bloodline_id: 1,
          corporation_id: 1_000_167,
          security_status: 0,
        }),
      characterCorpHistory: async () =>
        ok([{ corporation_id: 1_000_167, record_id: 1, start_date: "2026-12-05T10:00:00Z" }]),
    } as unknown as EsiClient;

    await lookupNameJob.run({ name: "fresh pilot" }, ctx);

    expect(char(2_123_000_001).name).toBe("Fresh Pilot");
    expect(char(2_123_000_001).corporation_id).toBe(1_000_167);
    expect(stored("Fresh Pilot").hits).toEqual([
      { kind: "character", id: 2_123_000_001, name: "Fresh Pilot" },
      { kind: "corporation", id: 98_700_001, name: "Fresh Pilot" },
    ]);
    const queued = db.$client.prepare(`select type, dedupe_key from jobs`).all();
    expect(queued).toEqual([{ type: "refresh-corporation", dedupe_key: "refresh-corporation:98700001" }]);
  });

  it("records 'nobody' for a name EVE does not know", async () => {
    ctx.esi = { ids: async () => ok({}) } as unknown as EsiClient;
    await lookupNameJob.run({ name: "Nobody Here" }, ctx);
    expect(stored("nobody here").hits).toEqual([]);
  });
});

describe("killmail-feed", () => {
  // No pacing in tests; the real gate keeps R2Z2 at 10 requests/s.
  beforeEach(() => configureHost("r2z2.zkillboard.com", 0, true));
  afterEach(() => vi.unstubAllGlobals());

  const pkg = (seq: number) => ({
    killmail_id: 1000 + seq,
    hash: `h${seq}`,
    esi: {
      killmail_id: 1000 + seq,
      killmail_time: "2026-12-06T19:30:00Z",
      solar_system_id: 30000142,
      victim: { character_id: 90000010, corporation_id: 98000010, ship_type_id: 587, damage_taken: 1 },
      attackers: [{ character_id: 90000011, corporation_id: 98000011, final_blow: true, damage_done: 1 }],
    },
    zkb: { hash: `h${seq}`, totalValue: 10 },
    sequence_id: seq,
    uploaded_at: 1797000000 + seq,
  });

  /** R2Z2 with these sequences published and `head` in sequence.json; returns the URLs asked. */
  const r2z2 = (published: number[], head: number) => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      if (url.endsWith("/sequence.json")) return Response.json({ sequence: head });
      const seq = Number(url.match(/\/(\d+)\.json$/)?.[1]);
      return published.includes(seq) ? Response.json(pkg(seq)) : new Response("", { status: 404 });
    });
    return urls;
  };
  const headCalls = (urls: string[]) => urls.filter((u) => u.endsWith("/sequence.json")).length;
  const feedRows = () =>
    db.$client.prepare(`select seq, package from killmail_feed order by seq`).all() as {
      seq: number;
      package: string;
    }[];

  it("starts at the head, keeps the raw packages and does not poll sequence.json while caught up", async () => {
    const urls = r2z2([500, 501], 500);
    await readFeed(db, () => {}, { runMs: 150, waitMs: 20 });
    expect(headCalls(urls)).toBe(1); // only to find the start
    expect(urls.filter((u) => u.endsWith("/502.json")).length).toBeGreaterThan(2); // waited, asked again
    const rows = feedRows();
    expect(rows.map((r) => r.seq)).toEqual([500, 501]);
    expect(JSON.parse(rows[0]?.package ?? "{}")).toEqual(pkg(500));
    expect(kvGet<{ seq: number }>(db, "r2z2:sequence")?.seq).toBe(502);
    expect(db.$client.prepare(`select count(*) n from killmails`).get()).toEqual({ n: 2 });
  });

  it("asks sequence.json only after repeated misses, then skips the gap", async () => {
    kvSet(db, "r2z2:sequence", { seq: 100 });
    const urls = r2z2([101, 102], 102);
    await readFeed(db, () => {}, { runMs: 400, waitMs: 5 });
    const name = (u: string) => u.slice(u.lastIndexOf("/") + 1);
    // Ten misses on 100, then one look at sequence.json, then 100 is skipped as a gap.
    expect(urls.slice(0, 13).map(name)).toEqual([
      ...Array(10).fill("100.json"),
      "sequence.json",
      "101.json",
      "102.json",
    ]);
    // Caught up at 103: sequence.json again only after ten more misses in a row.
    urls.forEach((u, i) => {
      if (i > 10 && name(u) === "sequence.json")
        expect(urls.slice(i - 10, i).map(name)).toEqual(Array(10).fill("103.json"));
    });
    expect(feedRows().map((r) => r.seq)).toEqual([101, 102]);
    expect(kvGet<{ seq: number }>(db, "r2z2:sequence")?.seq).toBe(103);
  });

  it("carries the miss count across runs", async () => {
    kvSet(db, "r2z2:sequence", { seq: 100, head: 99 });
    const urls = r2z2([], 99);
    await readFeed(db, () => {}, { runMs: 60, waitMs: 20 });
    expect(headCalls(urls)).toBe(0);
    const misses = kvGet<{ misses: number }>(db, "r2z2:sequence")?.misses ?? 0;
    expect(misses).toBeGreaterThan(0);
    expect(misses).toBeLessThan(10);
  });

  it("drops raw packages older than the retention", () => {
    const now = Date.now();
    const insert = db.$client.prepare(
      `insert into killmail_feed (seq, received_at, package) values (?, ?, '{}')`,
    );
    insert.run(1, Math.floor(now / 1000) - 49 * 3600);
    insert.run(2, Math.floor(now / 1000) - 47 * 3600);
    expect(pruneKillmailFeed(db, now)).toBe(1);
    expect(feedRows().map((r) => r.seq)).toEqual([2]);
  });
});
