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
});
