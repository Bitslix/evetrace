import { describe, expect, it } from "vitest";
import { lifetimeGangSizes, lifetimeMonthly, pvpProfile, trimZkbStats } from "./pvp";

/** Shape of zKillboard's /api/stats/characterID/<id>/ answer, cut down. */
const raw = {
  type: "characterID",
  shipsDestroyed: 1792,
  shipsLost: 199,
  pointsDestroyed: 2917,
  pointsLost: 1056,
  iskDestroyed: 340638412700.4,
  iskLost: 6595918875,
  soloKills: 22,
  soloLosses: 59,
  dangerRatio: 78,
  gangRatio: 99,
  avgGangSize: 8.4,
  topLists: [{ type: "character", values: [] }],
  topAllTime: [
    { type: "character", data: [{ kills: 1774, characterID: 1311513768 }] },
    {
      type: "ship",
      data: [
        { kills: 199, isk: 1, shipTypeID: 11371 },
        { kills: 188, isk: 1, shipTypeID: 624 },
        { kills: 0, shipTypeID: 670 },
      ],
    },
  ],
  rankHistory: { alltime: {} },
  rankings: {
    alltime: {
      all: {
        metrics: {
          shipsDestroyed: 1792,
          shipsLost: 199,
          iskDestroyed: 1,
          iskLost: 1,
          pointsDestroyed: 1,
          pointsLost: 1,
        },
        ranks: { overall: 73601, shipsDestroyed: 55678 },
      },
    },
    recent: { all: { metrics: { shipsDestroyed: 18, shipsLost: 5 }, ranks: { overall: 52433 } } },
  },
  groups: {
    "25": { groupID: 25, shipsLost: 41, shipsDestroyed: 197, iskDestroyed: 3087054097.6, iskLost: 393659203 },
    "30": { groupID: 30, shipsDestroyed: 0 },
  },
  months: {
    "202612": { year: 2026, month: 12, shipsDestroyed: 18, shipsLost: 5 },
    "201406": { year: 2014, month: 6, shipsDestroyed: 67, shipsLost: 6 },
    "201407": { year: 2014, month: 7, shipsDestroyed: 0, shipsLost: 0 },
  },
  labels: {
    "tz:eu": { shipsDestroyed: 1275, shipsLost: 113 },
    "tz:use": { shipsDestroyed: 404, shipsLost: 61 },
    "loc:lowsec": { shipsDestroyed: 1424, shipsLost: 145 },
    "loc:highsec": { shipsDestroyed: 171, shipsLost: 32 },
    "#:1": { shipsDestroyed: 76, shipsLost: 41 },
    "#:5+": { shipsDestroyed: 611, shipsLost: 39 },
    "#:10+": { shipsDestroyed: 773, shipsLost: 36 },
    "isk:100b+": { shipsDestroyed: 1 },
    empty: { shipsDestroyed: 0 },
  },
  recentLabels: { "tz:use": { shipsDestroyed: 15, shipsLost: 4 } },
};

describe("trimZkbStats", () => {
  it("keeps totals, ranks, labels, groups and months", () => {
    const s = trimZkbStats(raw);
    expect(s?.totals).toMatchObject({
      shipsDestroyed: 1792,
      shipsLost: 199,
      iskDestroyed: 340638412700,
      soloKills: 22,
    });
    expect(s?.dangerRatio).toBe(78);
    expect(s?.ranks.alltime?.ranks.overall).toBe(73601);
    expect(s?.ranks.recent?.metrics.shipsDestroyed).toBe(18);
    expect(s?.ranks.weekly).toBeUndefined();
    expect(s?.labels.alltime["tz:eu"]).toEqual({ d: 1275, l: 113 });
    expect(s?.labels.alltime.empty).toBeUndefined();
    expect(s?.labels.recent).toEqual({ "tz:use": { d: 15, l: 4 } });
    expect(s?.labels.weekly).toEqual({});
    expect(s?.groups).toEqual([{ groupId: 25, d: 197, l: 41, iskD: 3087054098, iskL: 393659203 }]);
    // Oldest first, empty months dropped.
    expect(s?.months.map((m) => m.month)).toEqual(["2014-06", "2026-12"]);
    // Lifetime ships flown on kills, without zero rows.
    expect(s?.ships).toEqual([
      { typeId: 11371, kills: 199 },
      { typeId: 624, kills: 188 },
    ]);
    expect(JSON.stringify(s)).not.toContain("topLists");
  });

  it("is null without a single kill or loss, or for an error answer", () => {
    expect(trimZkbStats({ activepvp: {}, info: { id: 1 } })).toBeNull();
    expect(trimZkbStats({ error: "Invalid type or id" })).toBeNull();
    expect(trimZkbStats(null)).toBeNull();
  });
});

describe("pvpProfile", () => {
  it("sums up a veteran", () => {
    const p = pvpProfile(trimZkbStats(raw));
    expect(p).toMatchObject({
      level: "veteran",
      kills: 1792,
      losses: 199,
      soloKills: 22,
      firstMonth: "2014-06",
      lastMonth: "2026-12",
      activeMonths: 2,
      recentKills: 18,
    });
    expect(p.iskEfficiency).toBeCloseTo(0.981, 3);
    expect(p.space).toMatchObject({ label: "Lowsec", count: 1569 });
    expect(p.space?.share).toBeCloseTo(1569 / 1991, 5);
    expect(p.timezone).toMatchObject({ label: "Europe", count: 1388 });
    // By kills: 773 kills with 10–24 attackers beat 611 with 5–9.
    expect(p.gang).toMatchObject({ label: "10–24 attackers", count: 773 });
  });

  it("grades by kills", () => {
    const level = (kills: number) => pvpProfile(trimZkbStats({ shipsDestroyed: kills, shipsLost: 1 })).level;
    expect(level(0)).toBe("none");
    expect(level(1)).toBe("little");
    expect(level(25)).toBe("occasional");
    expect(level(250)).toBe("experienced");
    expect(level(1000)).toBe("veteran");
    expect(pvpProfile(null).level).toBe("none");
  });
});

describe("lifetime activity from zKillboard", () => {
  const stats = trimZkbStats(raw);

  it("completes our months with zKillboard's, the larger count per month", () => {
    const ours = [
      { month: "2026-11", kills: 3, losses: 0 },
      { month: "2026-12", kills: 20, losses: 1 },
    ];
    expect(lifetimeMonthly(ours, stats)).toEqual([
      { month: "2014-06", kills: 67, losses: 6 },
      { month: "2026-11", kills: 3, losses: 0 },
      { month: "2026-12", kills: 20, losses: 5 },
    ]);
    expect(lifetimeMonthly(ours, null)).toEqual(ours);
  });

  it("reads lifetime kills per gang size from the labels", () => {
    expect(lifetimeGangSizes(stats)).toEqual([
      { bucket: "1 attacker", kills: 76 },
      { bucket: "5–9 attackers", kills: 611 },
      { bucket: "10–24 attackers", kills: 773 },
    ]);
    expect(lifetimeGangSizes(null)).toEqual([]);
  });
});
