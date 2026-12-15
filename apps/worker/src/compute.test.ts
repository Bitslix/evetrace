import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ACTIVITY_FULL_EVERY_S,
  type ActivityState,
  activityProfileKey,
  activityStateKey,
  altScoring,
  altScoringKey,
  buildActivityProfile,
  CORP_ALTS_REUSE_MAX_S,
  type CorpAlts,
  refreshActivityProfile,
  type SqlReader,
  type StoredAlts,
} from "@evetrace/analysis";
import { type Db, openDb, runMigrations } from "@evetrace/db";
import type { EsiClient } from "@evetrace/esi";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { computeNice } from "./compute/nice";
import { closeComputePool } from "./compute/pool";
import { type AltScores, runCompute } from "./compute/tasks";
import type { JobContext } from "./context";
import { activityProfile } from "./jobs/activity-profiles";
import { altScoringScheduled } from "./jobs/alt-scoring";
import { kvGet, kvSet } from "./lib/kv";
import { JobQueue } from "./queue";
import { ingestKillmail } from "./services/killmails";

let dir: string;
let db: Db;
let ctx: JobContext;
let reader: SqlReader;
let threads: string | undefined;

beforeAll(() => {
  // Inline on the test's connection: no compute threads.
  threads = process.env.WORKER_COMPUTE_THREADS;
  process.env.WORKER_COMPUTE_THREADS = "0";
});

afterAll(() => {
  if (threads === undefined) delete process.env.WORKER_COMPUTE_THREADS;
  else process.env.WORKER_COMPUTE_THREADS = threads;
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "evetrace-compute-"));
  db = openDb({ url: `file:${join(dir, "test.db")}` });
  runMigrations(db);
  ctx = { db, esi: {} as EsiClient, queue: new JobQueue(db), log: () => {}, isDev: true };
  const c = db.$client;
  reader = { all: <T>(sql: string, ...params: unknown[]) => c.prepare(sql).all(...params) as T[] };
});

afterEach(async () => {
  await closeComputePool();
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("computeNice", () => {
  it("defaults to 10 and stays within 0..19", () => {
    expect(computeNice({})).toBe(10);
    expect(computeNice({ WORKER_COMPUTE_NICE: "0" })).toBe(0);
    expect(computeNice({ WORKER_COMPUTE_NICE: "5" })).toBe(5);
    expect(computeNice({ WORKER_COMPUTE_NICE: "40" })).toBe(19);
    expect(computeNice({ WORKER_COMPUTE_NICE: "-5" })).toBe(0);
    expect(computeNice({ WORKER_COMPUTE_NICE: "fast" })).toBe(10);
  });
});

const ALLIANCE = 99_000_001;
const OTHER = 99_000_002;
const SYSTEMS = [30_000_142, 30_000_144, 30_002_187];
const SHIPS = [587, 11_198, 670, 24_690];

/**
 * A small-gang killmail between the alliance (corps 98000001/2, pilots 9000000x) and another one
 * (corp 98000009), its shape derived from `n` so runs are repeatable. Even n: the alliance kills.
 */
function killmail(n: number, time: number) {
  const ours = (i: number) => ({
    character_id: 90_000_000 + ((n + i) % 7),
    corporation_id: 98_000_001 + ((n + i) % 2),
    alliance_id: ALLIANCE,
  });
  const theirs = (i: number) => ({
    character_id: 90_000_100 + ((n + i) % 5),
    corporation_id: 98_000_009,
    alliance_id: OTHER,
  });
  const weWin = n % 2 === 0;
  const attackers = Array.from({ length: 1 + (n % 4) * 3 }, (_, i) => ({
    ...(weWin ? ours(i) : theirs(i)),
    ship_type_id: SHIPS[(n + i) % SHIPS.length],
    final_blow: i === 0,
    damage_done: 100,
  }));
  return {
    km: {
      killmail_id: 1_000 + n,
      killmail_time: new Date(time * 1000).toISOString(),
      solar_system_id: SYSTEMS[n % SYSTEMS.length] as number,
      victim: { ...(weWin ? theirs(9) : ours(9)), ship_type_id: SHIPS[n % SHIPS.length], damage_taken: 500 },
      attackers,
    },
    zkb: { hash: `h${n}`, totalValue: 1_000_000 * (1 + (n % 5)) },
  };
}

const T0 = Date.UTC(2026, 0, 1) / 1000;
const ingest = (from: number, to: number, time: (n: number) => number) => {
  for (let n = from; n < to; n++) {
    const { km, zkb } = killmail(n, time(n));
    ingestKillmail(db, km, zkb);
  }
};

describe("refreshActivityProfile", () => {
  beforeEach(() => {
    const c = db.$client;
    c.prepare(
      `insert into sde_regions (id, name) values (10000002, 'The Forge'), (10000043, 'Domain')`,
    ).run();
    c.prepare(
      `insert into sde_systems (id, name, security, region_id, constellation_id) values
       (30000142, 'Jita', 0.9, 10000002, 20000020), (30000144, 'Perimeter', 0.9, 10000002, 20000020),
       (30002187, 'Amarr', 1.0, 10000043, 20000322)`,
    ).run();
  });

  it("counts on from the stored sums to the same profile as a count from scratch", () => {
    ingest(0, 40, (n) => T0 + n * 3_917);
    const first = refreshActivityProfile(reader, "alliance", ALLIANCE, undefined);
    expect(first.mode).toBe("full");
    expect(first.data).toEqual(buildActivityProfile(reader, "alliance", ALLIANCE));
    expect(first.data.totals.kills + first.data.totals.losses).toBe(40);

    // New killmails, and a backfilled one from long before: both are new rows.
    ingest(40, 55, (n) => T0 + n * 3_917);
    ingest(55, 60, (n) => T0 - 400 * 86_400 + n * 61);
    const next = refreshActivityProfile(reader, "alliance", ALLIANCE, first.state);
    expect(next.mode).toBe("delta");
    expect(next.read).toBeLessThan(first.read);
    const scratch = buildActivityProfile(reader, "alliance", ALLIANCE);
    expect(next.data).toEqual(scratch);
    expect(next.data.totals.kills + next.data.totals.losses).toBe(60);
    expect(next.data.firstAt).toBeLessThan(T0);
    expect(next.state.fullAt).toBe(first.state.fullAt);

    // The same for a corporation (its pilots too).
    const corp = refreshActivityProfile(reader, "corporation", 98_000_001, undefined);
    expect(corp.data).toEqual(buildActivityProfile(reader, "corporation", 98_000_001));
    expect(corp.data.pilots.length).toBeGreaterThan(0);

    // Nothing new for this alliance: the sums stand; rows of others move the mark on.
    const other = killmail(61, T0 + 100 * 86_400);
    ingestKillmail(
      db,
      { ...other.km, victim: { ...other.km.victim, alliance_id: OTHER }, attackers: [] },
      other.zkb,
    );
    const same = refreshActivityProfile(reader, "alliance", ALLIANCE, next.state);
    expect(same.mode).toBe("unchanged");
    expect(same.read).toBe(0);
    expect(same.data).toEqual(scratch);
    expect(same.state.upTo).toBeGreaterThan(next.state.upTo);
  });

  it("counts from scratch when the stored sums no longer add up, are old or of another version", () => {
    ingest(0, 20, (n) => T0 + n * 3_600);
    const { state } = refreshActivityProfile(reader, "alliance", ALLIANCE, undefined);
    const now = Math.floor(Date.now() / 1000);

    expect(refreshActivityProfile(reader, "alliance", ALLIANCE, { ...state, v: 0 }).mode).toBe("full");
    const old: ActivityState = { ...state, fullAt: now - ACTIVITY_FULL_EVERY_S - 1 };
    expect(refreshActivityProfile(reader, "alliance", ALLIANCE, old).mode).toBe("full");
    // A mark past the last row (the table was rebuilt).
    expect(
      refreshActivityProfile(reader, "alliance", ALLIANCE, { ...state, upTo: state.upTo + 1_000 }).mode,
    ).toBe("full");

    // A row gone from what was counted.
    db.$client
      .prepare(
        `delete from killmail_participants where rowid = (select min(rowid) from killmail_participants where alliance_id = ?)`,
      )
      .run(ALLIANCE);
    const recount = refreshActivityProfile(reader, "alliance", ALLIANCE, state);
    expect(recount.mode).toBe("full");
    expect(recount.data).toEqual(buildActivityProfile(reader, "alliance", ALLIANCE));
  });
});

describe("activity-profile job", () => {
  it("stores the profile and its sums, and reads only new rows next time", async () => {
    const lines: string[] = [];
    const job = { ...ctx, log: (l: string) => void lines.push(l) };
    ingest(0, 30, (n) => T0 + n * 3_600);
    await activityProfile.run({ kind: "alliance", id: ALLIANCE }, job);
    const state = kvGet<ActivityState>(db, activityStateKey("alliance", ALLIANCE));
    expect(state?.rows).toBeGreaterThan(0);
    expect(kvGet<{ at: number }>(db, activityProfileKey("alliance", ALLIANCE))?.at).toBeGreaterThan(0);

    ingest(30, 33, (n) => T0 + n * 3_600);
    await activityProfile.run({ kind: "alliance", id: ALLIANCE }, job);
    await activityProfile.run({ kind: "alliance", id: ALLIANCE }, job);
    expect(lines[0]).toMatch(/30 killmails \(full, \d+ rows read\)/);
    expect(lines[1]).toMatch(/33 killmails \(delta, \d+ rows read\)/);
    expect(lines[2]).toMatch(/33 killmails \(unchanged, 0 rows read\)/);
    const stored = kvGet<{ data: unknown }>(db, activityProfileKey("alliance", ALLIANCE));
    expect(stored?.data).toEqual(buildActivityProfile(reader, "alliance", ALLIANCE));
  });
});

const CORP = 98_000_500;
const DAY = 86_400;

/** Five members of one corp: two of them look like one player (joined together, alike names, born close). */
function seedCorp(now: number) {
  const c = db.$client;
  const members: [number, string, number, number][] = [
    [91_000_001, "Quorks Tadaruwa", now - 900 * DAY, now - 200 * DAY],
    [91_000_002, "Quorks Alt", now - 899 * DAY, now - 200 * DAY + 60],
    [91_000_003, "Hilda Brannigan", now - 500 * DAY, now - 120 * DAY],
    [91_000_004, "Mirko Velasquez", now - 300 * DAY, now - 90 * DAY],
    [91_000_005, "Senna Okoye", now - 100 * DAY, now - 30 * DAY],
  ];
  const ins = c.prepare(
    `insert into characters (id, name, corporation_id, is_biomassed, birthday, last_employment_change, created_at)
     values (?, ?, ?, 0, ?, ?, unixepoch())`,
  );
  const hist = c.prepare(
    `insert into char_corp_history (character_id, corporation_id, start_date) values (?, ?, ?)`,
  );
  for (const [id, name, born, joined] of members) {
    ins.run(id, name, CORP, born, joined);
    hist.run(id, CORP, joined);
  }
  c.prepare(
    `insert into copilot_pairs (char_a, char_b, shared_kills, first_seen, last_seen) values (?, ?, 12, ?, ?)`,
  ).run(91_000_001, 91_000_002, now - 100 * DAY, now - DAY);
}

describe("scheduled alt scoring", () => {
  const score = async () =>
    (await runCompute(reader, { task: "alt-scoring", kind: "corporation", id: CORP })) as AltScores;

  it("keeps a corporation's clusters while its members read the same", async () => {
    const now = Math.floor(Date.now() / 1000);
    seedCorp(now);
    await altScoringScheduled.run({ kind: "corporation", id: CORP }, ctx);
    const first = kvGet<StoredAlts<CorpAlts>>(db, altScoringKey("corporation", CORP));
    expect(first?.fingerprint).toBeTruthy();
    expect(first?.data.analysed).toBe(5);

    const again = await score();
    expect(again.reused).toBe(true);
    expect(again.data).toEqual(first?.data);
    expect(again.computedAt).toBe(first?.computedAt);

    // A member renamed: scored again.
    db.$client.prepare(`update characters set name = 'Quorks Main' where id = 91000001`).run();
    expect((await score()).reused).toBe(false);
  });

  it("scores again on new shared kills, a new member or after the longest wait", async () => {
    const now = Math.floor(Date.now() / 1000);
    seedCorp(now);
    await altScoringScheduled.run({ kind: "corporation", id: CORP }, ctx);
    const stored = kvGet<StoredAlts<CorpAlts>>(
      db,
      altScoringKey("corporation", CORP),
    ) as StoredAlts<CorpAlts>;

    db.$client.prepare(`update copilot_pairs set shared_kills = 13`).run();
    expect((await score()).reused).toBe(false);
    db.$client.prepare(`update copilot_pairs set shared_kills = 12`).run();
    expect((await score()).reused).toBe(true);

    kvSet(db, altScoringKey("corporation", CORP), { ...stored, computedAt: now - CORP_ALTS_REUSE_MAX_S - 1 });
    expect((await score()).reused).toBe(false);
    kvSet(db, altScoringKey("corporation", CORP), stored);

    db.$client
      .prepare(
        `insert into characters (id, name, corporation_id, is_biomassed, birthday, last_employment_change, created_at)
         values (91000006, 'New Guy', ?, 0, ?, ?, unixepoch())`,
      )
      .run(CORP, now - 10 * DAY, now - 3_600);
    expect((await score()).reused).toBe(false);
  });

  it("changes the fingerprint when a member's stint stops being brief", () => {
    const now = Math.floor(Date.now() / 1000);
    seedCorp(now);
    db.$client
      .prepare(`insert into char_corp_history (character_id, corporation_id, start_date) values (?, ?, ?)`)
      .run(91_000_005, CORP, now - DAY);
    const s = altScoring(reader);
    expect(s.corpAltFingerprint(CORP, now)).toBe(s.corpAltFingerprint(CORP, now + 60));
    expect(s.corpAltFingerprint(CORP, now)).not.toBe(s.corpAltFingerprint(CORP, now + 3 * DAY));
  });
});
