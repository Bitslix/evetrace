import { describe, expect, it } from "vitest";
import {
  ACTIVITY_ONLY_CAP,
  ALT_MIN_SCORE,
  type AltFeatures,
  altLevel,
  careerOverlap,
  crowdPlayers,
  levenshtein,
  nameSimilarity,
  scoreAlt,
} from "./alts";

const flat = new Array(24).fill(0);
const base: AltFeatures = {
  nameA: "Kraygorn Maulerant",
  nameB: "Zorbo Thelonious",
  syncEvents: [],
  birthdayDeltaDays: 900,
  sameFirstCorp: false,
  sharedKills: 0,
  killmailsA: 0,
  killmailsB: 0,
  hoursA: flat,
  hoursB: flat,
};
const sync = (corpId: number, crowd = 2) => ({ corpId, join: true, leave: true, crowd, npc: false });

describe("scoreAlt", () => {
  it("scores synchronous hopping through several small corps high", () => {
    const r = scoreAlt({ ...base, syncEvents: [sync(98000001), sync(98000002), sync(98000003)] });
    expect(r.score).toBeGreaterThanOrEqual(50);
    expect(r.signals[0]?.key).toBe("sync");
  });

  it("discounts a whole-corp block move (big crowd)", () => {
    const r = scoreAlt({ ...base, syncEvents: [sync(98000001, 60)] });
    expect(r.score).toBeLessThan(5);
  });

  it("keeps random fleet mates low", () => {
    const evening = flat.map((_, h) => (h >= 18 && h <= 22 ? 10 : 0));
    const r = scoreAlt({
      ...base,
      sharedKills: 3,
      killmailsA: 400,
      killmailsB: 650,
      hoursA: evening,
      hoursB: evening,
    });
    expect(r.score).toBeLessThan(15);
  });

  it("adds up independent signals and explains each", () => {
    const r = scoreAlt({
      ...base,
      nameB: "Kraygorn Maulerant 2",
      birthdayDeltaDays: 0.2,
      sameFirstCorp: true,
      sharedKills: 30,
      killmailsA: 200,
      killmailsB: 35,
      syncEvents: [sync(98000001)],
    });
    expect(r.signals.map((s) => s.key).sort()).toEqual(["batch", "creation", "killmails", "name", "sync"]);
    expect(r.score).toBeGreaterThan(60);
    expect(r.score).toBeLessThanOrEqual(100);
  });
});

describe("corp mates are not alts", () => {
  const evening = flat.map((_, h) => (h >= 18 && h <= 22 ? 10 : 0));

  it("a fleet mate whose own killmails were never fetched stays below the list", () => {
    // B's 40 known killmails are exactly the 40 shared ones – that says nothing about B.
    const r = scoreAlt({
      ...base,
      sharedKills: 40,
      sharedGangs: { small: 15, mid: 25 },
      killmailsA: 189,
      killmailsB: 40,
      hoursA: evening,
      hoursB: evening,
    });
    expect(r.score).toBeLessThan(ALT_MIN_SCORE);
    expect(r.signals.map((s) => s.key)).not.toContain("timezone");
  });

  it("caps flying together without any identity signal", () => {
    const r = scoreAlt({
      ...base,
      sharedKills: 120,
      sharedGangs: { small: 120, mid: 0 },
      killmailsA: 130,
      killmailsB: 400,
      hoursA: evening,
      hoursB: evening,
    });
    expect(r.score).toBe(ACTIVITY_ONLY_CAP);
    expect(r.note).toMatch(/Held at/);
  });

  it("small gangs weigh more than fleets", () => {
    const f = { ...base, sharedKills: 30, killmailsA: 60, killmailsB: 90 };
    const gang = scoreAlt({ ...f, sharedGangs: { small: 30, mid: 0 } }).score;
    const fleet = scoreAlt({ ...f, sharedGangs: { small: 0, mid: 0 } }).score;
    expect(gang).toBeGreaterThan(fleet * 3);
  });
});

describe("group moves", () => {
  it("a squad of twenty hopping corps together is not a pair", () => {
    const r = scoreAlt({ ...base, syncEvents: Array.from({ length: 12 }, (_, i) => sync(98000001 + i, 20)) });
    expect(r.score).toBeLessThan(ALT_MIN_SCORE);
  });

  it("two characters hopping alone stay strong", () => {
    const r = scoreAlt({ ...base, syncEvents: Array.from({ length: 4 }, (_, i) => sync(98000001 + i, 2)) });
    expect(r.score).toBeGreaterThanOrEqual(50);
  });
});

describe("altLevel", () => {
  it("splits listed scores into three steps", () => {
    expect([40, 55, 75].map(altLevel)).toEqual(["moderate", "strong", "very-strong"]);
  });
});

describe("friends are not alts", () => {
  it("one corp joined together, plus fleets, stays unlisted", () => {
    const r = scoreAlt({
      ...base,
      syncEvents: [{ corpId: 98000001, join: true, leave: false, crowd: 2, npc: false, joinTight: true }],
      sharedKills: 40,
      sharedGangs: { small: 5, mid: 35 },
      killmailsA: 187,
      killmailsB: 120,
      sharedCorps: [{ corpId: 98000001, corpName: "Friends", members: 15, overlapDays: 1100, role: null }],
    });
    expect(r.score).toBeLessThan(ALT_MIN_SCORE);
  });

  it("passing through a service corp on the same day counts for almost nothing", () => {
    const r = scoreAlt({
      ...base,
      syncEvents: [
        { corpId: 1465050528, join: true, leave: true, crowd: 2, npc: false, joinTight: false, brief: true },
      ],
    });
    expect(r.score).toBeLessThan(5);
  });
});

describe("small corps together", () => {
  const corp = (members: number, overlapDays: number, role: "ceo" | "creator" | null = null) => ({
    corpId: 98000001,
    corpName: "Holding",
    members,
    overlapDays,
    role,
  });

  it("years in a five-man corp the other runs is listed", () => {
    const r = scoreAlt({ ...base, sharedCorps: [corp(5, 3650, "ceo")] });
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
    expect(r.signals[0]?.key).toBe("corp");
  });

  it("a big corp says nothing, a fresh member of a tiny one little", () => {
    expect(scoreAlt({ ...base, sharedCorps: [corp(40, 3650, "ceo")] }).signals).toEqual([]);
    expect(scoreAlt({ ...base, sharedCorps: [corp(3, 7)] }).score).toBeLessThan(ALT_MIN_SCORE);
  });

  it("moving in sync within minutes beats the 48 h window", () => {
    const ev = (tight: boolean) =>
      Array.from({ length: 2 }, (_, i) => ({
        corpId: 98000001 + i,
        join: true,
        leave: true,
        crowd: 2,
        npc: false,
        joinTight: tight,
        leaveTight: tight,
      }));
    expect(scoreAlt({ ...base, syncEvents: ev(true) }).score).toBeGreaterThan(
      scoreAlt({ ...base, syncEvents: ev(false) }).score,
    );
  });
});

describe("name similarity", () => {
  const sim = (a: string, b: string, common?: Set<string>) => nameSimilarity(a, b, common);

  it("detects alt suffixes and a number added to a name", () => {
    expect(sim("Big Bob", "Big Bob Alt")).toMatchObject({ kind: "suffix", value: 0.9 });
    expect(sim("Big Bob", "Big Bob 2")).toMatchObject({ kind: "series", value: 0.9 });
    expect(sim("Quorks", "Quorks Cyno").kind).toBe("suffix");
    expect(sim("Py Te", "Py Te II").kind).toBe("series");
  });

  it("detects numbered series, closer numbers count more", () => {
    expect(sim("689006", "689002")).toMatchObject({ kind: "series", value: 1 });
    expect(sim("Mack N Cheese1", "Mack N Cheese2").value).toBe(1);
    expect(sim("zLegion 05", "zLegion 10").value).toBe(1);
    expect(sim("NM1000", "NM1050").value).toBe(0.75);
    expect(sim("shadow561", "shadow7719").reason).toBeNull();
    expect(sim("shadow561", "shadow961").reason).toBeNull();
  });

  it("ignores far-apart plain numbers, short numbers and generated stub names", () => {
    expect(sim("689006", "712345").reason).toBeNull();
    expect(sim("12", "13").reason).toBeNull();
    expect(sim("Caldari Citizen 90013676", "Caldari Citizen 90013677").reason).toBeNull();
    expect(sim("Character 90002475", "Character 90002476").reason).toBeNull();
  });

  it("handles single names and first + last names", () => {
    expect(sim("Quorks", "Quorks Tadaruwa")).toMatchObject({ kind: "single", value: 0.5 });
    expect(sim("Quorks", "Quorkz").kind).toBe("typo");
    expect(sim("Py Te", "PyTe")).toMatchObject({ kind: "spelling", value: 0.6 });
    expect(sim("Py Te", "Te Py").kind).toBe("swapped");
  });

  it("ignores name parts many characters share", () => {
    const common = new Set(["alexander", "skywalker"]);
    expect(sim("Alexander Rennak", "Alexander Neal", common).reason).toBeNull();
    expect(sim("Skywalker", "Darius Skywalker", common).reason).toBeNull();
    expect(sim("JQoin Gengod", "Sallaria Gengod", common)).toMatchObject({ kind: "part", value: 0.4 });
  });

  it("treats names that differ only in I / l as the same name", () => {
    expect(sim("SixShooter IllIlIllIl", "SixShooter llllIlIIlI")).toMatchObject({
      kind: "lookalike",
      value: 0.9,
    });
    expect(sim("IIIlIllIlI", "lIlllIIIlI").kind).toBe("lookalike");
    // Another letter changed as well: not a look-alike.
    expect(sim("SixShooter IllIlIllIl", "SixShooter IllIlIllIx").kind).not.toBe("lookalike");
  });

  it("a look-alike set created minutes apart in one corp is one batch", () => {
    // SixShooter case from production: four characters rolled within 25 minutes, moving together.
    const r = scoreAlt({
      ...base,
      nameA: "SixShooter IllIlIllIl",
      nameB: "SixShooter llllIlIIlI",
      birthdayDeltaDays: 21 / 1440,
      career: { bothDays: 29, togetherDays: 27 },
    });
    expect(r.signals.find((s) => s.key === "batch")?.label).toBe("One batch of characters");
    // Name and creation alone already make it strong; corp moves and shared kills add the rest.
    expect(altLevel(r.score)).toBe("strong");
    // The name alone still lists nobody.
    expect(
      scoreAlt({ ...base, nameA: "SixShooter IllIlIllIl", nameB: "SixShooter llllIlIIlI" }).score,
    ).toBeLessThan(ALT_MIN_SCORE);
  });

  it("short names one letter apart are a weak hint, a letter series", () => {
    expect(sim("Py Te", "Py Ta")).toMatchObject({ kind: "short", value: 0.5 });
    expect(sim("Py Te", "Py To")).toMatchObject({ kind: "short", value: 0.5 });
    expect(sim("AB1", "AB2")).toMatchObject({ kind: "short", value: 0.5 });
  });

  it("a short letter series in the same corp is backed by the corp history", () => {
    const alone = scoreAlt({ ...base, nameA: "Py Te", nameB: "Py Ta" });
    expect(alone.score).toBe(15);
    const r = scoreAlt({ ...base, nameA: "Py Te", nameB: "Py Ta", sameCorp: true, birthdayDeltaDays: 0.01 });
    expect(r.signals.find((s) => s.key === "batch")?.label).toBe("Name and corp history match");
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
  });

  it("does not match two-character names or unrelated names", () => {
    expect(sim("Py", "Pa").reason).toBeNull();
    expect(sim("Py", "Py Te").reason).toBeNull();
    expect(sim("Alice Smith", "Bob Jones").reason).toBeNull();
    expect(sim("Quorks", "Quorks").reason).toBeNull();
    expect(levenshtein("kitten", "sitting")).toBe(3);
  });

  it("never lists a candidate on the name alone", () => {
    const r = scoreAlt({ ...base, nameA: "689006", nameB: "689002" });
    expect(r.signals.map((s) => s.key)).toEqual(["name"]);
    expect(r.score).toBeLessThan(ALT_MIN_SCORE);
  });

  it("covers series numbered up to 20 apart", () => {
    expect(sim("Aemeath", "Aemeath01")).toMatchObject({ kind: "series", value: 0.9 });
    expect(sim("Aemeath01", "Aemeath20").value).toBe(1);
    expect(sim("Aemeath1", "Aemeath01").value).toBe(1);
    expect(sim("Aemeath01", "Aemeath45").value).toBe(0.75);
  });

  it("a series created and moved together is one batch, a strong indication", () => {
    const tight = { ...sync(98000001, 20), leave: false, joinTight: true };
    const r = scoreAlt({
      ...base,
      nameA: "NM1007",
      nameB: "NM1006",
      birthdayDeltaDays: 0.3,
      syncEvents: [tight],
    });
    expect(r.signals.find((s) => s.key === "batch")?.points).toBe(25);
    expect(r.score).toBeGreaterThanOrEqual(55);
  });

  it("a series moving corp in lockstep again and again is a batch too", () => {
    const tight = (corpId: number) => ({ ...sync(corpId, 20), joinTight: true, leaveTight: true });
    const r = scoreAlt({
      ...base,
      nameA: "NM1007",
      nameB: "NM1017",
      syncEvents: [tight(98000001), tight(98000002), tight(98000003)],
    });
    expect(r.signals.find((s) => s.key === "batch")?.points).toBe(25);
    expect(altLevel(r.score)).toBe("strong");
  });

  it("a series in the same corp, created weeks apart, is a batch", () => {
    const r = scoreAlt({
      ...base,
      nameA: "Mack N Cheese1",
      nameB: "Mack N Cheese9",
      birthdayDeltaDays: 12,
      sameCorp: true,
    });
    expect(r.signals.find((s) => s.key === "batch")?.points).toBe(25);
    expect(altLevel(r.score)).toBe("strong");
  });

  it("a name that is only alike needs the corp history to back it up", () => {
    const alike = { ...base, nameA: "Py Te", nameB: "PyTe", birthdayDeltaDays: 0.3 };
    expect(scoreAlt(alike).signals.find((s) => s.key === "batch")).toBeUndefined();
    const r = scoreAlt({ ...alike, sameCorp: true });
    const batch = r.signals.find((s) => s.key === "batch");
    expect(batch?.label).toBe("Name and corp history match");
    expect(batch?.detail).toContain("in the same corp");
    const single = scoreAlt({ ...base, nameA: "Quorks", nameB: "Quorks Tadaruwa", sameCorp: true });
    expect(single.signals.find((s) => s.key === "batch")?.points).toBe(15);
  });

  it("no batch for a loosely similar name", () => {
    const r = scoreAlt({ ...base, nameA: "Anna Petrov", nameB: "Anna Petrova", birthdayDeltaDays: 0.3 });
    expect(r.signals.find((s) => s.key === "batch")).toBeUndefined();
  });

  it("a numbered series created together is listed", () => {
    const r = scoreAlt({ ...base, nameA: "689006", nameB: "689002", birthdayDeltaDays: 0.1 });
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
  });
});

describe("creation date", () => {
  it("is exact to the minute and counts more the closer it is", () => {
    const minutes = scoreAlt({ ...base, birthdayDeltaDays: 3 / 1440 }).signals[0];
    const hours = scoreAlt({ ...base, birthdayDeltaDays: 5 / 24 }).signals[0];
    expect(minutes?.detail).toBe("Created 3 minutes apart");
    expect(hours?.detail).toBe("Created 5 hours apart");
    expect(minutes?.points).toBeGreaterThan(hours?.points ?? 0);
  });

  it("falls back to the character ids when the birthday is unknown", () => {
    const r = scoreAlt({ ...base, birthdayDeltaDays: null, idA: 2123384935, idB: 2123384942 });
    expect(r.signals[0]).toMatchObject({ key: "creation", points: 15 });
    expect(r.signals[0]?.detail).toContain("ids 7 apart");
    const old = scoreAlt({ ...base, birthdayDeltaDays: null, idA: 90000001, idB: 90000002 });
    expect(old.signals).toHaveLength(0);
  });
});

describe("one switch, not two", () => {
  it("leaving one corp and joining the next at once counts once", () => {
    const t = 1_400_000_000;
    const switchOnce = scoreAlt({
      ...base,
      syncEvents: [
        { corpId: 98000001, join: false, leave: true, crowd: 2, npc: false, leaveTight: true, leaveAt: t },
        { corpId: 98000002, join: true, leave: false, crowd: 2, npc: false, joinTight: true, joinAt: t + 60 },
      ],
    });
    const leaveOnly = scoreAlt({
      ...base,
      syncEvents: [
        { corpId: 98000001, join: false, leave: true, crowd: 2, npc: false, leaveTight: true, leaveAt: t },
      ],
    });
    expect(switchOnce.score).toBe(leaveOnly.score);
  });
});

describe("separate careers", () => {
  const Y = 365 * 86_400;
  const now = 20 * Y;

  it("measures time in the same player corp against time both were in player corps", () => {
    const c = careerOverlap(
      [{ corporationId: 98000001, start: 0, end: 10 * Y }],
      [
        { corporationId: 98000001, start: 2 * Y, end: 4 * Y },
        { corporationId: 98000002, start: 4 * Y, end: null },
        { corporationId: 1000107, start: 0, end: 2 * Y },
      ],
      now,
    );
    expect(Math.round(c.bothDays / 365)).toBe(8);
    expect(Math.round(c.togetherDays / 365)).toBe(2);
  });

  it("friends who met for a while lose points; a follower keeps them", () => {
    const f = {
      ...base,
      sharedCorps: [
        { corpId: 98000001, corpName: "Crew", members: 5, overlapDays: 1000, role: "ceo" as const },
      ],
    };
    const apart = scoreAlt({ ...f, career: { bothDays: 5000, togetherDays: 1000 } });
    const follower = scoreAlt({ ...f, career: { bothDays: 3000, togetherDays: 2600 } });
    expect(apart.signals.map((x) => x.key)).toContain("apart");
    expect(apart.score).toBeLessThan(follower.score);
    expect(follower.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
  });
});

describe("a numbered set moving along counts as one player", () => {
  const day = Date.UTC(2026, 9, 23) / 1000;
  const set = Array.from({ length: 12 }, (_, i) => ({
    id: 2124799810 + i,
    name: `zyc${String(i + 1).padStart(3, "0")}`,
    birthday: day + 47_000 + i * 120,
  }));
  const main = { id: 2124799649, name: "yuchen001", birthday: day + 39_000 };

  it("folds characters with numbered names created the same day", () => {
    expect(crowdPlayers([main, ...set])).toBe(2);
  });

  it("keeps a squad with unrelated names as separate players", () => {
    const squad = ["Kraygorn Maulerant", "Zorbo Thelonious", "Py Te", "Aria Voss"].map((name, i) => ({
      id: 2124000000 + i * 50,
      name,
      birthday: day + i * 60,
    }));
    expect(crowdPlayers(squad)).toBe(4);
  });

  it("does not fold a series rolled on different days (a name sold on or reused)", () => {
    const spread = set.slice(0, 3).map((c, i) => ({ ...c, birthday: day + i * 10 * 86_400 }));
    expect(crowdPlayers(spread)).toBe(3);
  });

  it("lifts the group discount for a main moving with its numbered set", () => {
    const t = 1_790_000_000;
    const moves = (crowd: number, batched?: number) =>
      [0, 1, 2, 3].map((i) => ({
        corpId: 98000001 + i,
        join: true,
        leave: true,
        crowd,
        npc: false,
        joinTight: true,
        leaveTight: true,
        joinAt: t + i * 20 * 86_400,
        leaveAt: t + (i + 1) * 20 * 86_400 - 3600,
        ...(batched ? { batched } : {}),
      }));
    const squad = scoreAlt({ ...base, syncEvents: moves(14) });
    const folded = scoreAlt({ ...base, syncEvents: moves(2, 12) });
    expect(squad.score).toBeLessThan(ALT_MIN_SCORE);
    expect(folded.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
    expect(folded.signals[0]?.detail).toContain("one numbered set");
  });
});

describe("another first letter", () => {
  it("reads a long name with only the initial changed as one set", () => {
    for (const [a, b] of [
      ["Calteriana", "Galteriana"],
      ["Kalterina", "Palterina"],
      ["Py Calteriana", "Py Halteriana"],
    ])
      expect(nameSimilarity(a as string, b as string)).toMatchObject({ kind: "initial", value: 0.9 });
  });

  it("leaves short rhymes and other changes as weaker matches", () => {
    expect(nameSimilarity("Mason", "Jason").kind).not.toBe("initial");
    expect(nameSimilarity("Fighter", "Lighter").kind).not.toBe("initial");
    expect(nameSimilarity("Calteriana", "Galterianb").kind).not.toBe("initial");
    expect(nameSimilarity("Calteriana Smith", "Galteriana Jones").kind).not.toBe("initial");
    expect(nameSimilarity("Catherine", "Katherine", new Set(["catherine"])).kind).not.toBe("initial");
  });

  it("backs the name with the creation date like a numbered series", () => {
    const r = scoreAlt({ ...base, nameA: "Calteriana", nameB: "Galteriana", birthdayDeltaDays: 0.01 });
    expect(r.signals.map((x) => x.key)).toContain("batch");
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
    const alone = scoreAlt({ ...base, nameA: "Calteriana", nameB: "Galteriana" });
    expect(alone.score).toBeLessThan(ALT_MIN_SCORE);
  });
});

describe("an alt with an unrelated name", () => {
  it("is listed on corp history and creation alone", () => {
    const t = 1_790_000_000;
    const r = scoreAlt({
      ...base,
      nameA: "Kraygorn Maulerant",
      nameB: "Zorbo Thelonious",
      birthdayDeltaDays: 0.02,
      syncEvents: [0, 1, 2].map((i) => ({
        corpId: 98000001 + i,
        join: true,
        leave: false,
        crowd: 2,
        npc: false,
        joinTight: true,
        joinAt: t + i * 30 * 86_400,
      })),
      sharedCorps: [{ corpId: 98000009, corpName: "Holding", members: 2, overlapDays: 200, role: "ceo" }],
    });
    expect(nameSimilarity("Kraygorn Maulerant", "Zorbo Thelonious").kind).toBeNull();
    expect(r.score).toBeGreaterThanOrEqual(75);
  });
});
