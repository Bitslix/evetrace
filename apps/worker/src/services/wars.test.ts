import { describe, expect, it } from "vitest";
import { parseWar } from "./wars";

describe("parseWar", () => {
  it("maps times, stats and sides; alliances win over corps, allies join once", () => {
    const { war, sides } = parseWar({
      id: 1,
      declared: "2026-12-07T17:20:00Z",
      started: "2026-12-08T17:20:00Z",
      mutual: false,
      open_for_allies: true,
      aggressor: { alliance_id: 99000001, corporation_id: 98000001, isk_destroyed: 5e8, ships_killed: 3 },
      defender: { corporation_id: 98000002, isk_destroyed: 0, ships_killed: 0 },
      allies: [{ corporation_id: 98000003 }, { alliance_id: 99000004 }, { corporation_id: 98000003 }],
    });
    expect(war).toMatchObject({
      id: 1,
      declared: 1796664000,
      started: 1796750400,
      finished: null,
      aggressorIsk: 5e8,
      aggressorShips: 3,
      openForAllies: true,
    });
    expect(sides).toEqual([
      { entityId: 99000001, entityType: "alliance", side: "aggressor" },
      { entityId: 98000002, entityType: "corporation", side: "defender" },
      { entityId: 98000003, entityType: "corporation", side: "ally" },
      { entityId: 99000004, entityType: "alliance", side: "ally" },
    ]);
  });
});
