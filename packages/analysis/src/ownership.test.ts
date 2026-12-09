import { describe, expect, it } from "vitest";
import { assessOwnership } from "./ownership";

const DAY = 86_400;
const T0 = 1_500_000_000;
/** n killmails, one a day from `start`, at the given UTC hour. */
const kms = (start: number, n: number, hour: number) =>
  Array.from({ length: n }, (_, i) => start + i * DAY - (start % DAY) + hour * 3600);

describe("assessOwnership", () => {
  it("nothing public: no verdict, no signals", () => {
    const r = assessOwnership({ listings: [], killTimes: kms(T0, 30, 20), corpJoins: [] });
    expect(r).toEqual({ verdict: "none", pivot: null, signals: [] });
  });

  it("a listing alone is a possible sale", () => {
    const r = assessOwnership({ listings: [{ createdAt: T0, sold: false }], killTimes: [], corpJoins: [] });
    expect(r.verdict).toBe("possible");
    expect(r.signals.map((s) => s.key)).toEqual(["bazaar"]);
  });

  it("listing + dormancy + new hours + new corp is likely", () => {
    const listing = T0 + 800 * DAY;
    const r = assessOwnership({
      listings: [{ createdAt: listing, sold: false }],
      killTimes: [...kms(T0, 20, 19), ...kms(listing + 10 * DAY, 20, 3)],
      corpJoins: [{ at: listing + 5 * DAY, npc: false }],
    });
    expect(r.verdict).toBe("likely");
    expect(r.pivot).toBe(listing);
    expect(r.signals.map((s) => s.key)).toEqual(["bazaar", "dormancy", "timezone", "corp"]);
  });

  it("a sold title makes it likely on its own", () => {
    const r = assessOwnership({ listings: [{ createdAt: T0, sold: true }], killTimes: [], corpJoins: [] });
    expect(r.verdict).toBe("likely");
  });

  it("without a listing, dormancy alone says nothing; with changed hours it is possible", () => {
    const back = T0 + 600 * DAY;
    const same = assessOwnership({
      listings: [],
      killTimes: [...kms(T0, 20, 19), ...kms(back, 20, 19)],
      corpJoins: [],
    });
    expect(same.verdict).toBe("none");
    const shifted = assessOwnership({
      listings: [],
      killTimes: [...kms(T0, 20, 19), ...kms(back, 20, 4)],
      corpJoins: [],
    });
    expect(shifted.verdict).toBe("possible");
    expect(shifted.pivot).toBe(kms(back, 1, 4)[0]);
  });

  it("one fleet night after the break is no timezone change", () => {
    const back = T0 + 3000 * DAY;
    // 23 killmails between 22:00 and 05:00 of one night, after years of evening play.
    const night = Array.from({ length: 23 }, (_, i) => back - (back % DAY) + 22 * 3600 + i * 1000);
    const r = assessOwnership({ listings: [], killTimes: [...kms(T0, 35, 19), ...night], corpJoins: [] });
    expect(r.verdict).toBe("none");
    expect(r.signals).toEqual([]);
  });

  it("a shift of two hours is the same player", () => {
    const back = T0 + 600 * DAY;
    const r = assessOwnership({
      listings: [],
      killTimes: [...kms(T0, 20, 19), ...kms(back, 20, 21)],
      corpJoins: [],
    });
    expect(r.verdict).toBe("none");
  });

  it("a fleet burst counts as one active hour, not one vote per killmail", () => {
    const back = T0 + 600 * DAY;
    // After the break: mostly 03:00 on many days, plus one huge 19:00 fight.
    const burst = Array.from(
      { length: 60 },
      (_, i) => back + 30 * DAY - ((back + 30 * DAY) % DAY) + 19 * 3600 + i * 30,
    );
    const r = assessOwnership({
      listings: [],
      killTimes: [...kms(T0, 20, 19), ...kms(back, 20, 3), ...burst],
      corpJoins: [],
    });
    expect(r.signals.map((s) => s.key)).toContain("timezone");
  });
});
