import { DOOMHEIM_CORP_ID } from "@evetrace/shared";
import { describe, expect, it } from "vitest";
import { cosineSimilarity, estimateTimezone } from "./activity";
import { detectMassMoves, massMoveThreshold } from "./corp-events";
import { deriveEndDates } from "./history";
import { membershipSeries } from "./series";

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe("deriveEndDates", () => {
  it("chains end dates by record id, last stint open", () => {
    const out = deriveEndDates([
      { recordId: 3, corporationId: 98000003, startDate: d("2022-01-01") },
      { recordId: 1, corporationId: 1000167, startDate: d("2020-01-01") },
      { recordId: 2, corporationId: 98000002, startDate: d("2021-01-01") },
    ]);
    expect(out.map((s) => s.recordId)).toEqual([1, 2, 3]);
    expect(out[0]?.endDate).toEqual(d("2021-01-01"));
    expect(out[1]?.endDate).toEqual(d("2022-01-01"));
    expect(out[2]?.endDate).toBeNull();
  });

  it("closes the open stint when the character is biomassed", () => {
    const out = deriveEndDates(
      [{ recordId: 1, corporationId: 98000001, startDate: d("2020-05-05") }],
      DOOMHEIM_CORP_ID,
    );
    expect(out[0]?.endDate).toEqual(d("2020-05-05"));
  });
});

describe("activity", () => {
  it("cosine similarity of identical profiles is 1", () => {
    const p = Array.from({ length: 24 }, (_, h) => (h >= 18 && h <= 22 ? 10 : 1));
    expect(cosineSimilarity(p, p)).toBeCloseTo(1);
  });

  it("estimates EUTZ / USTZ / AUTZ from peaks", () => {
    const peakAt = (h: number) => Array.from({ length: 24 }, (_, i) => (i === h ? 50 : 1));
    expect(estimateTimezone(peakAt(19))?.label).toBe("EUTZ");
    expect(estimateTimezone(peakAt(1))?.label).toBe("USTZ");
    expect(estimateTimezone(peakAt(10))?.label).toBe("AUTZ");
    expect(estimateTimezone(new Array(24).fill(0))).toBeNull();
  });
});

describe("detectMassMoves", () => {
  const day = 86_400;
  const move = (characterId: number, fromCorpId: number, toCorpId: number, at: number) => ({
    characterId,
    fromCorpId,
    toCorpId,
    at,
  });

  it("finds a block move to the same destination within the window", () => {
    const t = [1, 2, 3, 4, 5].map((c, i) => move(c, 98000001, 98000002, 1_000_000 + i * 3600));
    t.push(move(6, 98000001, 98000003, 1_000_000)); // different destination: not part of it
    const events = detectMassMoves(t);
    const exodus = events.find((e) => e.type === "mass_exodus");
    expect(exodus).toMatchObject({ corporationId: 98000001, otherCorpId: 98000002 });
    expect(exodus?.characterIds).toHaveLength(5);
    expect(events.find((e) => e.type === "mass_join")).toMatchObject({
      corporationId: 98000002,
      otherCorpId: 98000001,
    });
  });

  it("ignores moves spread over a longer time and ignored corps", () => {
    const spread = [1, 2, 3, 4, 5].map((c, i) => move(c, 98000001, 98000002, 1_000_000 + i * 2 * day));
    expect(detectMassMoves(spread)).toHaveLength(0);
    const npc = [1, 2, 3, 4, 5].map((c) => move(c, 1000167, 98000002, 1_000_000));
    expect(detectMassMoves(npc, { ignoreCorp: (id) => id < 2_000_000 })).toHaveLength(0);
  });

  it("scales the threshold with the corporation's size", () => {
    expect(massMoveThreshold(4)).toBe(5);
    expect(massMoveThreshold(10)).toBe(5);
    expect(massMoveThreshold(100)).toBe(50);
    expect(massMoveThreshold(12_000)).toBe(6000);

    const t = [1, 2, 3, 4, 5].map((c) => move(c, 98000001, 98000002, 1_000_000));
    const sizes: Record<number, number> = { 98000001: 12_000, 98000002: 8 };
    const events = detectMassMoves(t, {
      requiredCount: (e) => massMoveThreshold(sizes[e.corporationId] ?? 0),
    });
    // 5 of 12,000 leaving is no exodus; 5 joining a corp of 8 is a mass join.
    expect(events.map((e) => e.type)).toEqual(["mass_join"]);
  });
});

describe("membershipSeries", () => {
  const day = 86_400;
  const t0 = Date.UTC(2025, 0, 1) / 1000;

  it("tracks joins, leaves and the running total per bucket", () => {
    const { granularity, points } = membershipSeries(
      [
        { start: t0, end: null },
        { start: t0 + day, end: t0 + 3 * day },
        { start: t0 + 2 * day, end: null },
      ],
      t0 + 4 * day,
    );
    expect(granularity).toBe("day");
    expect(points.map((p) => p.active)).toEqual([1, 2, 3, 2, 2]);
    expect(points[3]).toMatchObject({ joined: 0, left: 1 });
  });

  it("counts members from before the window into the initial total", () => {
    const { points } = membershipSeries(
      [
        { start: t0 - 400 * day, end: null },
        { start: t0 - 300 * day, end: t0 - 200 * day },
        { start: t0 + day, end: null },
      ],
      t0 + 2 * day,
      { from: t0, granularity: "day" },
    );
    expect(points[0]?.active).toBe(1);
    expect(points.at(-1)?.active).toBe(2);
  });

  it("gives the same window from only the stints still open at its start, given the earliest start", () => {
    const stints = [
      { start: t0 - 900 * day, end: t0 - 800 * day },
      { start: t0 - 400 * day, end: null },
      { start: t0 - 300 * day, end: t0 - 200 * day },
      { start: t0 - 100 * day, end: t0 + 5 * day },
      { start: t0 + 20 * day, end: null },
    ];
    const now = t0 + 60 * day;
    const from = t0 - 30 * day;
    const open = stints.filter((s) => s.end === null || s.end >= from);
    expect(membershipSeries(open, now, { from, earliest: t0 - 900 * day })).toEqual(
      membershipSeries(stints, now, { from }),
    );
    // A window starting after the first join, with no stint reaching into it, still has its points.
    const gone = stints.slice(0, 1);
    expect(membershipSeries([], now, { from, earliest: t0 - 900 * day })).toEqual(
      membershipSeries(gone, now, { from }),
    );
  });
});
