import { describe, expect, it } from "vitest";
import { classifyRole, type FittedModule, nameHint, type RoleKillmail } from "./roles";

// Ship groups and types.
const SHIPS = {
  buzzard: [11192, 830],
  stiletto: [11198, 831],
  sabre: [22456, 541],
  onyx: [11995, 894],
  arazu: [11969, 833],
  heron: [605, 25],
  probe: [586, 25],
  catalyst: [16240, 420],
  prowler: [12735, 1202],
  capsule: [670, 29],
  rifter: [587, 25],
} as const;

// Modules: [typeId, groupId].
const M = {
  cyno: { typeId: 21096, groupId: 658 },
  covertCyno: { typeId: 28646, groupId: 658 },
  industrialCyno: { typeId: 52694, groupId: 658 },
  covopsCloak: { typeId: 11578, groupId: 330 },
  protoCloak: { typeId: 11370, groupId: 330 },
  probeLauncher: { typeId: 18639, groupId: 481 },
  dataAnalyzer: { typeId: 22175, groupId: 538 },
  cargoScanner: { typeId: 442, groupId: 47 },
  bubble: { typeId: 22782, groupId: 589 },
  hicBubble: { typeId: 28654, groupId: 899 },
  point: { typeId: 3242, groupId: 52 },
} satisfies Record<string, FittedModule>;

let nextId = 1;
function loss(
  ship: keyof typeof SHIPS,
  fit: FittedModule[] | null,
  opts: Partial<RoleKillmail> = {},
): RoleKillmail {
  const [shipTypeId, shipGroupId] = SHIPS[ship];
  return {
    id: nextId++,
    time: 1_700_000_000 + nextId,
    isLoss: true,
    shipTypeId,
    shipGroupId,
    fit,
    security: -0.4,
    ...opts,
  };
}
function kill(ship: keyof typeof SHIPS, opts: Partial<RoleKillmail> = {}): RoleKillmail {
  const [shipTypeId, shipGroupId] = SHIPS[ship];
  return {
    id: nextId++,
    time: 1_700_000_000 + nextId,
    isLoss: false,
    shipTypeId,
    shipGroupId,
    fit: null,
    security: -0.4,
    ...opts,
  };
}

describe("classifyRole", () => {
  it("has no verdict without a loss", () => {
    expect(classifyRole([])).toBeNull();
    expect(classifyRole([kill("stiletto")])).toBeNull();
    expect(classifyRole([loss("capsule", [])])).toBeNull();
  });

  it("calls a single Buzzard loss with no kills a scout", () => {
    const v = classifyRole([loss("buzzard", [M.covopsCloak]), loss("capsule", [])]);
    expect(v?.role).toBe("scout");
    expect(v?.evidence[0]?.moduleTypeId).toBe(M.covopsCloak.typeId);
    expect(v?.losses).toBe(1);
  });

  it("counts an interceptor even when its fit is not known", () => {
    expect(classifyRole([loss("stiletto", null)])?.role).toBe("scout");
  });

  it("counts a cloaked T1 frigate but not a cloaked blockade runner", () => {
    expect(classifyRole([loss("heron", [M.protoCloak])])?.role).toBe("scout");
    expect(classifyRole([loss("prowler", [M.covopsCloak])])).toBeNull();
  });

  it("is no scout once the pilot kills more than a handful", () => {
    expect(classifyRole([loss("buzzard", [M.covopsCloak])], 40)).toBeNull();
  });

  it("needs most losses in scout ships", () => {
    expect(classifyRole([loss("buzzard", []), loss("rifter", []), loss("rifter", [])])).toBeNull();
    expect(classifyRole([loss("buzzard", []), loss("stiletto", []), loss("rifter", [])])?.role).toBe("scout");
  });

  it("finds a cyno alt, and its kind", () => {
    expect(classifyRole([loss("arazu", [M.cyno, M.covopsCloak])])?.role).toBe("cyno");
    expect(classifyRole([loss("buzzard", [M.covertCyno, M.covopsCloak])])?.role).toBe("covert-cyno");
    expect(classifyRole([loss("heron", [M.industrialCyno])])?.role).toBe("industrial-cyno");
  });

  it("calls a fighting pilot a cyno alt only when most losses carry a cyno", () => {
    const fights = Array.from({ length: 4 }, () => loss("rifter", [M.point]));
    expect(classifyRole([loss("arazu", [M.cyno]), ...fights], 300)).toBeNull();
    expect(
      classifyRole([loss("arazu", [M.cyno]), loss("arazu", [M.cyno]), loss("rifter", [])], 300)?.role,
    ).toBe("cyno");
  });

  it("picks the cyno kind seen most often, the newer one on a tie", () => {
    const v = classifyRole([
      loss("arazu", [M.cyno], { time: 1 }),
      loss("arazu", [M.cyno], { time: 2 }),
      loss("buzzard", [M.covertCyno], { time: 3 }),
    ]);
    expect(v?.role).toBe("cyno");
    expect(v?.matching).toBe(2);
    expect(
      classifyRole([loss("arazu", [M.cyno], { time: 1 }), loss("buzzard", [M.covertCyno], { time: 2 })])
        ?.role,
    ).toBe("covert-cyno");
  });

  it("finds a ganker scout only in highsec", () => {
    expect(classifyRole([loss("probe", [M.cargoScanner], { security: 0.9 })])?.role).toBe("ganker-scout");
    expect(classifyRole([loss("probe", [M.cargoScanner], { security: 0.3 })])).toBeNull();
  });

  it("finds a bubble alt by its losses and kills", () => {
    expect(classifyRole([loss("sabre", [M.bubble, M.protoCloak])])?.role).toBe("bubble");
    expect(
      classifyRole([loss("onyx", [M.hicBubble]), kill("onyx"), kill("onyx"), kill("rifter")], 900)?.role,
    ).toBe("bubble");
    // A pilot who mostly fights in other ships and once lost a dictor.
    expect(
      classifyRole([loss("sabre", [M.bubble]), kill("rifter"), kill("rifter"), kill("sabre")], 900),
    ).toBeNull();
  });

  it("finds an explorer, and does not call them a scout", () => {
    const v = classifyRole([loss("heron", [M.probeLauncher, M.dataAnalyzer, M.protoCloak])]);
    expect(v?.role).toBe("explorer");
    expect(v?.evidence[0]?.moduleTypeId).toBe(M.dataAnalyzer.typeId);
  });

  it("keeps the newest evidence first, at most three", () => {
    const v = classifyRole([1, 5, 3, 4, 2].map((t) => loss("buzzard", [M.covopsCloak], { time: t })));
    expect(v?.evidence.map((e) => e.time)).toEqual([5, 4, 3]);
    expect(v?.matching).toBe(5);
  });

  it("uses zKillboard's lifetime kills when they exceed our own", () => {
    expect(classifyRole([loss("buzzard", [])], 2)?.kills).toBe(2);
    expect(classifyRole([loss("buzzard", [])], null)?.kills).toBe(0);
  });
});

describe("nameHint", () => {
  it("reads cyno or scout from a part after the first", () => {
    expect(nameHint("Bob Cyno")).toEqual({ role: "cyno", word: "Cyno" });
    expect(nameHint("Jane van Scout2")).toEqual({ role: "scout", word: "Scout2" });
    expect(nameHint("Mike CynoAlt")).toEqual({ role: "cyno", word: "CynoAlt" });
  });

  it("ignores the first part and names without the words", () => {
    expect(nameHint("Cyno")).toBeNull();
    expect(nameHint("Scout Master")).toBeNull();
    expect(nameHint("Jane Doe")).toBeNull();
    expect(nameHint(null)).toBeNull();
  });
});

describe("classifyRole with a name", () => {
  it("calls a pilot named cyno a cyno alt without any killmail", () => {
    const v = classifyRole([], null, "Bob Cyno");
    expect(v?.role).toBe("cyno");
    expect(v?.evidence).toEqual([]);
    expect(v?.nameWord).toBe("Cyno");
  });

  it("calls a pilot named scout a scout without any killmail, but not one who fights", () => {
    expect(classifyRole([], 0, "Jane Scout")?.role).toBe("scout");
    expect(classifyRole([], 40, "Jane Scout")).toBeNull();
    expect(classifyRole([loss("rifter", [])], 3, "Jane Scout")?.evidence).toEqual([]);
  });

  it("takes a single cyno loss of a fighting pilot when the name says cyno", () => {
    const fights = Array.from({ length: 4 }, () => loss("rifter", [M.point]));
    expect(classifyRole([loss("arazu", [M.cyno]), ...fights], 300)).toBeNull();
    const v = classifyRole([loss("arazu", [M.cyno]), ...fights], 300, "Bob Cyno");
    expect(v?.role).toBe("cyno");
    expect(v?.nameWord).toBe("Cyno");
  });

  it("takes any scout loss and a few more kills when the name says scout", () => {
    const losses = [loss("buzzard", []), loss("rifter", []), loss("rifter", [])];
    expect(classifyRole(losses, 12)).toBeNull();
    expect(classifyRole(losses, 12, "Jane Scout")?.role).toBe("scout");
    expect(classifyRole(losses, 30, "Jane Scout")).toBeNull();
  });

  it("lets the losses win over the name", () => {
    const v = classifyRole([loss("arazu", [M.cyno])], 0, "Jane Scout");
    expect(v?.role).toBe("cyno");
    expect(v?.nameWord).toBeNull();
  });
});
