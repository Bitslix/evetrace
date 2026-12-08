import { describe, expect, it } from "vitest";
import { corpHopper, type HopperStint, hopperHint } from "./hopper";

const DAY = 86_400;
const NOW = 2_000_000_000;

/** n consecutive player stints of `days` each, ending `endAgo` days before NOW, in distinct corps. */
function run(n: number, days: number, endAgo = 0, firstCorp = 98_000_000): HopperStint[] {
  const out: HopperStint[] = [];
  let t = NOW - endAgo * DAY - n * days * DAY;
  for (let i = 0; i < n; i++) {
    out.push({ corporationId: firstCorp + i, start: t, end: t + days * DAY, npc: false });
    t += days * DAY;
  }
  return out;
}

describe("corpHopper", () => {
  it("flags a fast recent pace", () => {
    const v = corpHopper(run(6, 30), NOW);
    expect(v?.level).toBe("hopper");
    expect(v?.reason).toBe("recent");
    expect(v?.recent).toBe(6);
  });

  it("grades the recent pace in levels", () => {
    expect(corpHopper(run(3, 30), NOW)).toBeNull();
    expect(corpHopper(run(4, 30), NOW)?.level).toBe("possible");
    expect(corpHopper(run(12, 20), NOW)?.level).toBe("serial");
  });

  it("grades careers in levels", () => {
    expect(corpHopper(run(20, 100, 400), NOW)?.level).toBe("possible");
    expect(corpHopper(run(30, 60, 400), NOW)?.level).toBe("hopper");
    expect(corpHopper(run(60, 30, 400), NOW)?.level).toBe("serial");
  });

  it("flags a long career of short stays even when the last year was quiet", () => {
    const v = corpHopper([...run(50, 25, 400), ...run(1, 300, 0, 99_000_000)], NOW);
    if (!v) throw new Error("expected a corp hopper");
    expect(v.reason).toBe("career");
    expect(v.level).toBe("serial");
    expect(v.corps).toBe(51);
    expect(hopperHint(v)).toMatch(/51 different player corporations, typically staying 4 weeks/);
  });

  it("leaves many corps with long stays alone", () => {
    expect(corpHopper(run(30, 200), NOW)).toBeNull();
  });

  it("ignores NPC corps and repeat stints in the same corp", () => {
    const npc = run(40, 5, 400).map((s) => ({ ...s, npc: true }));
    const sameCorp = run(30, 10, 400).map((s) => ({ ...s, corporationId: 98_000_001 }));
    expect(corpHopper([...npc, ...sameCorp], NOW)).toBeNull();
  });
});
