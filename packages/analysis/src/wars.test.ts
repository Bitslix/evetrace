import { describe, expect, it } from "vitest";
import { corpWarIntervals, type DodgeStint, warDodging, warPeriods, warsDuring } from "./wars";

const DAY = 86_400;
const NOW = 2_000_000_000;
const d = (n: number) => NOW - n * DAY;
const CORP = 98_000_001;

describe("warPeriods", () => {
  it("merges overlapping wars and bridges short peace", () => {
    const p = warPeriods(
      [
        { warId: 1, start: d(100), end: d(80) },
        { warId: 2, start: d(85), end: d(60) },
        { warId: 3, start: d(57), end: d(40) }, // 3-day gap: still one period
        { warId: 4, start: d(20), end: null }, // 20-day gap: new period, running
      ],
      NOW,
    );
    expect(p.map((x) => [x.start, x.end, x.ongoing, x.warIds])).toEqual([
      [d(100), d(40), false, [1, 2, 3]],
      [d(20), NOW, true, [4]],
    ]);
  });
});

describe("warsDuring", () => {
  it("counts only the wars live inside the window, each once", () => {
    const wars = [
      { warId: 1, start: d(100), end: d(80) }, // over before the window
      { warId: 2, start: d(85), end: d(60) },
      { warId: 2, start: d(55), end: d(50) }, // same war again (corp and alliance)
      { warId: 3, start: d(40), end: null }, // running
      { warId: 4, start: d(10), end: d(5) }, // starts after the window
    ];
    expect(warsDuring(wars, d(70), d(20), NOW)).toBe(2);
    expect(warsDuring(wars, d(70), NOW, NOW)).toBe(3);
  });
});

describe("corpWarIntervals", () => {
  it("adds alliance wars only while the corp was a member", () => {
    const w = corpWarIntervals(
      [{ warId: 1, start: d(300), end: d(290) }],
      new Map([[99_000_001, [{ warId: 2, start: d(200), end: d(100) }]]]),
      [{ allianceId: 99_000_001, start: d(150), end: null }],
      NOW,
    );
    expect(w).toEqual([
      { warId: 1, start: d(300), end: d(290) },
      { warId: 2, start: d(150), end: d(100) },
    ]);
  });
});

describe("warDodging", () => {
  const stint = (start: number, end: number | null, corporationId = CORP): DodgeStint => ({
    corporationId,
    start,
    end,
    npc: false,
  });
  const npc = (start: number, end: number | null): DodgeStint => ({
    corporationId: 1000167,
    start,
    end,
    npc: true,
  });

  it("spots sitting a war out and leaving as wars begin", () => {
    const periods = new Map([
      [
        CORP,
        [
          { start: d(400), end: d(380), ongoing: false, warIds: [1] },
          { start: d(200), end: d(170), ongoing: false, warIds: [2] },
        ],
      ],
    ]);
    const r = warDodging(
      [
        stint(d(500), d(398)),
        npc(d(398), d(375)),
        stint(d(375), d(195)),
        npc(d(195), d(165)),
        stint(d(165), null),
      ],
      periods,
      NOW,
    );
    expect(r.events.map((e) => e.kind)).toEqual(["sat-out", "sat-out"]);
    expect(r.level).toBe("dodger");
  });

  it("ignores leaving a corp that is always at war", () => {
    const periods = new Map([[CORP, [{ start: d(3000), end: NOW, ongoing: true, warIds: [1] }]]]);
    const r = warDodging([stint(d(500), d(100)), stint(d(90), d(10)), stint(d(5), null)], periods, NOW);
    expect(r.events).toEqual([]);
    expect(r.level).toBeNull();
  });

  it("needs more than one war start for a flag", () => {
    const periods = new Map([[CORP, [{ start: d(100), end: d(50), ongoing: false, warIds: [1] }]]]);
    const one = warDodging([stint(d(300), d(97)), npc(d(97), null)], periods, NOW);
    expect(one.events).toHaveLength(1);
    expect(one.level).toBeNull();
  });
});
