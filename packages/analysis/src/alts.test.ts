import { describe, expect, it } from "vitest";
import {
  ACTIVITY_ONLY_CAP,
  ALT_MIN_SCORE,
  ALT_WEAK_SCORE,
  type AltFeatures,
  altLevel,
  altListed,
  careerOverlap,
  codedName,
  corpSizeThen,
  crowdPlayers,
  evidenceKinds,
  levenshtein,
  nameParts,
  nameSimilarity,
  SIGNAL_MAX,
  sameScheme,
  scoreAlt,
  seriesName,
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
  it("lists a streamer's main and its channel character once they shared a corp", () => {
    // MrUnluckie / MrUnluckie Twitch: created four months apart, a few corps together over the years.
    const r = scoreAlt({
      ...base,
      nameA: "MrUnluckie",
      nameB: "MrUnluckie Twitch",
      birthdayDeltaDays: 115,
      career: { bothDays: 2200, togetherDays: 1100, sharedCorps: 3 },
    });
    expect(r.signals.map((s) => s.key)).toEqual(expect.arrayContaining(["name", "batch"]));
    expect(altListed(r)).toBe(true);
    // The name alone stays below the line.
    expect(altListed(scoreAlt({ ...base, nameA: "MrUnluckie", nameB: "MrUnluckie Twitch" }))).toBe(false);
  });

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
    // The hours come from the same killmails, so they add nothing; nor does anything else.
    expect(r.score).toBeLessThanOrEqual(ACTIVITY_ONLY_CAP);
    expect(r.signals.map((s) => s.key)).toEqual(["killmails"]);
  });

  it("holds flying together, the same place and similar hours at the cap together", () => {
    const r = scoreAlt({
      ...base,
      sharedKills: 120,
      sharedGangs: { small: 120, mid: 0 },
      killmailsA: 150,
      killmailsB: 400,
      nearby: 30,
      hoursA: evening,
      hoursB: evening,
    });
    expect(r.score).toBe(ACTIVITY_ONLY_CAP);
    expect(r.note).toMatch(/Held at/);
  });

  it("lets activity count as far as identity evidence backs it", () => {
    const f = {
      ...base,
      sharedKills: 120,
      sharedGangs: { small: 120, mid: 0 },
      killmailsA: 150,
      killmailsB: 400,
      nearby: 30,
      hoursA: evening,
      hoursB: evening,
    };
    const alone = scoreAlt(f).score;
    const backed = scoreAlt({ ...f, birthdayDeltaDays: 0.01 });
    const creation = backed.signals.find((s) => s.key === "creation")?.points ?? 0;
    expect(backed.score).toBeGreaterThan(alone + creation);
  });

  it("reads the shared kills against the less active character, whichever side it is", () => {
    const f = { ...base, sharedKills: 40, sharedGangs: { small: 40, mid: 0 } };
    const ab = scoreAlt({ ...f, killmailsA: 50, killmailsB: 500 });
    const ba = scoreAlt({ ...f, killmailsA: 500, killmailsB: 50 });
    expect(ab.score).toBe(ba.score);
    expect(ab.signals.find((s) => s.key === "killmails")?.detail).toMatch(/80% of the less active/);
  });

  it("falls back to the killmails on record when B's own were never fetched", () => {
    const r = scoreAlt({
      ...base,
      sharedKills: 40,
      sharedGangs: { small: 40, mid: 0 },
      killmailsA: 500,
      killmailsB: null,
    });
    expect(r.signals.find((s) => s.key === "killmails")?.detail).toMatch(/killmails on record/);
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
  it("splits scores into four steps and a hidden fifth", () => {
    expect([40, 55, 75].map(altLevel)).toEqual(["moderate", "strong", "very-strong"]);
    expect([ALT_WEAK_SCORE, ALT_MIN_SCORE - 1].map(altLevel)).toEqual(["weak", "weak"]);
    expect([0, ALT_WEAK_SCORE - 1].map(altLevel)).toEqual(["none", "none"]);
  });
});

describe("altListed", () => {
  const sig = (
    key: "corp" | "sync" | "killmails" | "nearby" | "timezone" | "name" | "batch",
    points: number,
  ) => ({
    key,
    label: key,
    points,
    max: SIGNAL_MAX[key],
    detail: "",
  });

  it("lists every moderate score", () => {
    expect(altListed({ score: ALT_MIN_SCORE, signals: [sig("corp", ALT_MIN_SCORE)] })).toBe(true);
  });

  it("lists a weak score only on two independent kinds of evidence", () => {
    expect(altListed({ score: 34, signals: [sig("corp", 34)] })).toBe(false);
    expect(altListed({ score: 34, signals: [sig("corp", 16), sig("sync", 19)] })).toBe(true);
  });

  it("counts a name and its batch, or the activity signals, as one kind each", () => {
    expect(evidenceKinds([sig("name", 15), sig("batch", 15)])).toBe(1);
    expect(evidenceKinds([sig("killmails", 10), sig("nearby", 8), sig("timezone", 6)])).toBe(1);
    expect(altListed({ score: 32, signals: [sig("name", 16), sig("batch", 16)] })).toBe(false);
  });

  it("ignores a kind of evidence that carries hardly any points", () => {
    expect(altListed({ score: 33, signals: [sig("corp", 30), sig("sync", 3)] })).toBe(false);
  });

  it("never lists below the weak level", () => {
    expect(altListed({ score: ALT_WEAK_SCORE - 1, signals: [sig("corp", 15), sig("sync", 14)] })).toBe(false);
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

  it("judges a corp by its size back then, once it was public", () => {
    // Down to five members today, but dozens passed through while both were there: a PvP corp.
    const pvp = { ...corp(5, 300), passed: 39, peers: 26 };
    expect(corpSizeThen(pvp)).toBe(39);
    expect(scoreAlt({ ...base, sharedCorps: [pvp] }).signals).toEqual([]);
    expect(scoreAlt({ ...base, sharedCorps: [corp(5, 300)] }).score).toBeGreaterThan(0);
    // Many at a time, even if few different ones.
    expect(corpSizeThen({ ...corp(2, 300), passed: 14, peers: 12 })).toBe(12);
  });

  it("counts the size back then even from incomplete records", () => {
    // Five today; the records known show about nine players at a time back then. Records can miss
    // members but never invent them, so nine is the lower bound.
    expect(corpSizeThen({ ...corp(5, 222), passed: 14, peers: 8.9 })).toBe(9);
    const then = scoreAlt({ ...base, sharedCorps: [{ ...corp(5, 222), passed: 14, peers: 8.9 }] }).score;
    expect(then).toBeLessThan(scoreAlt({ ...base, sharedCorps: [corp(5, 222)] }).score);
  });

  it("keeps a player's own corp small: its size is counted in players", () => {
    // A holding corp: a dozen characters over the years, two or three players at a time.
    const holding = { ...corp(2, 900, "ceo"), passed: 12, peers: 2.5 };
    expect(corpSizeThen(holding)).toBe(3);
    expect(scoreAlt({ ...base, sharedCorps: [holding] }).score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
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

  it("moves that never fall within minutes count for little more than half", () => {
    const loose = scoreAlt({
      ...base,
      syncEvents: Array.from({ length: 4 }, (_, i) => ({
        ...sync(98000001 + i),
        joinTight: false,
        leaveTight: false,
      })),
    });
    const unknown = scoreAlt({
      ...base,
      syncEvents: Array.from({ length: 4 }, (_, i) => sync(98000001 + i)),
    });
    expect(loose.score).toBeLessThan(unknown.score * 0.6);
    expect(loose.signals[0]?.detail).toMatch(/never within minutes/);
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

  it("reads a streaming platform added to a name as an alt suffix", () => {
    expect(sim("MrUnluckie", "MrUnluckie Twitch")).toMatchObject({ kind: "suffix", value: 0.9 });
    expect(sim("Big Bob", "Big Bob YouTube").kind).toBe("suffix");
    expect(sim("Big Bob YT", "Big Bob").kind).toBe("suffix");
    expect(sim("Quorks", "Quorks TTV").kind).toBe("suffix");
    // Two different names on the same channel are not one name.
    expect(sim("Alpha Twitch", "Bravo Twitch").kind).not.toBe("suffix");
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

describe("a set named with one stem and another code", () => {
  const sim = (a: string, b: string) => nameSimilarity(a, b);

  it("reads a stem with another code in capitals as a weak hint", () => {
    expect(sim("DarkerDY", "DarkerXD")).toMatchObject({ kind: "code", value: 0.5 });
    expect(sim("DarkerDY", "Darker LZ")).toMatchObject({ kind: "code", value: 0.5 });
    expect(sim("Miner-B7", "MinerX2")).toMatchObject({ kind: "code", value: 0.5 });
    // One letter apart is the stronger reading.
    expect(sim("DarkerLZ", "DarkerZZ").kind).toBe("typo");
  });

  it("leaves names in capitals, short stems, other lengths and plain words alone", () => {
    expect(codedName("DARKERIHON")).toBeNull();
    expect(codedName("Darkerknight")).toBeNull();
    expect(codedName("BobXD")).toBeNull();
    expect(sim("DarkerDY", "DarkerXYZ").kind).not.toBe("code");
    expect(sim("DarkerDY", "Darkerknight").reason).toBeNull();
    expect(sim("ShadowXD", "DarkerXD").reason).toBeNull();
    // Two numbers are the numbered series' to judge: "Raven74" / "Raven12" are random numbers.
    expect(sim("Raven740", "Raven120").kind).not.toBe("code");
  });

  it("is not listed on the name alone, but is once the corp history backs it", () => {
    const alone = scoreAlt({ ...base, nameA: "DarkerDY", nameB: "DarkerXD" });
    expect(altListed(alone)).toBe(false);
    const r = scoreAlt({
      ...base,
      nameA: "DarkerDY",
      nameB: "DarkerXD",
      sameCorp: true,
      career: { bothDays: 900, togetherDays: 850, sharedCorps: 4 },
      sharedCorps: [
        { corpId: 98771014, corpName: "Qiyue", members: 3, peers: 5, overlapDays: 29, role: "creator" },
      ],
    });
    expect(r.signals.find((s) => s.key === "batch")?.label).toBe("Name and corp history match");
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
  });
});

describe("a set named with one stem and another series word", () => {
  const sim = (a: string, b: string) => nameSimilarity(a, b);

  it("reads Greek letters, number words and their cuts glued onto one stem", () => {
    expect(seriesName("Pro MinGamma")).toEqual({ stem: "promin", word: "gamma" });
    expect(seriesName("Pro MinDelte")).toEqual({ stem: "promin", word: "delta" });
    expect(seriesName("Pro MinSec")).toEqual({ stem: "promin", word: "second" });
    expect(seriesName("Pro Min Epsilon")).toEqual({ stem: "promin", word: "epsilon" });
    expect(sim("Pro MinOne", "Pro MinGamma")).toMatchObject({ kind: "word", value: 0.5 });
    expect(sim("Pro MinSec", "Pro MinEpsilon")).toMatchObject({ kind: "word", value: 0.5 });
  });

  it("leaves short stems, numbers, other stems and plain words alone", () => {
    expect(seriesName("MinGamma")).toBeNull();
    expect(seriesName("Bob Alpha")).toBeNull();
    expect(seriesName("Pro Min2")).toBeNull();
    expect(seriesName("Pro MinGarden")).toBeNull();
    expect(sim("Pro MinOne", "Pro MaxGamma").kind).not.toBe("word");
    expect(sim("Pro MinDelte", "Pro MinDelta").kind).not.toBe("word");
  });

  it("is not listed on the name alone, but is once the corp history backs it", () => {
    const alone = scoreAlt({ ...base, nameA: "Pro MinOne", nameB: "Pro MinGamma" });
    expect(altListed(alone)).toBe(false);
    const r = scoreAlt({
      ...base,
      nameA: "Pro MinOne",
      nameB: "Pro MinGamma",
      sameCorp: true,
      career: { bothDays: 3000, togetherDays: 2900, sharedCorps: 3 },
      syncEvents: [1, 2, 3].map((i) => ({
        corpId: 98000000 + i,
        join: true,
        leave: false,
        crowd: 2,
        npc: false,
        joinTight: true,
        joinAt: 1_700_000_000 + i * 90 * 86_400,
      })),
    });
    expect(r.signals.find((s) => s.key === "batch")?.label).toBe("Name and corp history match");
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
  });
});

describe("a fleet moving within minutes counts as one player", () => {
  const squad = ["Kraygorn Maulerant", "Zorbo Thelonious", "Py Te", "Aria Voss"].map((name, i) => ({
    id: 2114000000 + i * 5000,
    name,
    birthday: 1_530_000_000 + i * 9 * 86_400,
  }));

  const fleet = ["Pro MinOne", "Pro MinSec", "Pro MinGamma", "Pro MinDelte"].map((name, i) => ({
    ...(squad[i] as (typeof squad)[number]),
    name,
  }));

  it("folds the characters the fleet links when their names follow one scheme", () => {
    expect(crowdPlayers(fleet)).toBe(4);
    expect(crowdPlayers(fleet, () => true)).toBe(1);
    const firstTwo = new Set([fleet[0]?.id, fleet[1]?.id]);
    expect(crowdPlayers(fleet, (a, b) => firstTwo.has(a) && firstTwo.has(b))).toBe(3);
  });

  it("keeps a squad of friends that always moves as one: unrelated names stay players", () => {
    expect(crowdPlayers(squad, () => true)).toBe(4);
  });
});

describe("a holding corp is not a career apart", () => {
  const Y = 365 * 86_400;
  const now = 3 * Y;
  const main = [
    { corporationId: 98000001, start: 0, end: 0.2 * Y },
    { corporationId: 98000002, start: 0.2 * Y, end: null },
  ];

  it("does not count the CEO parked in its own small corp as apart", () => {
    const parked = { corporationId: 98000001, start: 0, end: null };
    const plain = careerOverlap(main, [parked], now);
    expect(plain.togetherDays / plain.bothDays).toBeLessThan(0.1);
    const held = careerOverlap(main, [{ ...parked, holding: true }], now);
    expect(Math.round(held.bothDays)).toBe(Math.round(held.togetherDays));
  });

  it("counts a holding corp the other never joined: a friend who stopped playing parks too", () => {
    const own = careerOverlap(main, [{ corporationId: 98000009, start: 0, end: null, holding: true }], now);
    expect(own.togetherDays).toBe(0);
    expect(own.bothDays).toBeGreaterThan(2 * 365);
  });

  it("still counts the time both spent in it together", () => {
    const both = [{ corporationId: 98000001, start: 0, end: null, holding: true }];
    const c = careerOverlap([{ corporationId: 98000001, start: 0, end: null }], both, now);
    expect(Math.round(c.togetherDays)).toBe(3 * 365);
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
    expect(folded.signals[0]?.detail).toContain("count as one player");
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
      sharedCorps: [{ corpId: 98000009, corpName: "Holding", members: 2, overlapDays: 800, role: "ceo" }],
    });
    expect(nameSimilarity("Kraygorn Maulerant", "Zorbo Thelonious").kind).toBeNull();
    expect(r.score).toBeGreaterThanOrEqual(75);
  });
});

describe("A→B reads the same as B→A", () => {
  const swap = (f: AltFeatures): AltFeatures => ({
    ...f,
    nameA: f.nameB,
    nameB: f.nameA,
    killmailsA: f.killmailsB ?? f.killmailsBOnRecord ?? 0,
    killmailsAKnown: f.killmailsB !== null,
    killmailsB: f.killmailsAKnown === false ? null : f.killmailsA,
    killmailsBOnRecord: f.killmailsA,
    hoursA: f.hoursB,
    hoursB: f.hoursA,
  });
  const evening = flat.map((_, h) => (h >= 18 && h <= 22 ? 10 : 0));

  it("when neither side's own killmails were fetched", () => {
    const f: AltFeatures = {
      ...base,
      sharedKills: 11,
      sharedGangs: { small: 11, mid: 0 },
      killmailsA: 254,
      killmailsAKnown: false,
      killmailsB: null,
      killmailsBOnRecord: 14,
      hoursA: evening,
      hoursB: evening,
    };
    expect(scoreAlt(f).score).toBe(scoreAlt(swap(f)).score);
    expect(scoreAlt(f).signals.find((s) => s.key === "killmails")?.detail).toMatch(
      /4% of the killmails on record/,
    );
  });

  it("when one side's stint matches two of the other's", () => {
    const t = 1_700_000_000;
    // A: one stint, joined and left; B: left and rejoined in between, so two stints.
    const one = [
      {
        corpId: 98000001,
        join: true,
        leave: true,
        crowd: 2,
        joinCrowd: 2,
        leaveCrowd: 4,
        npc: false,
        joinAt: t,
        leaveAt: t + 90 * 86_400,
      },
    ];
    const two = [
      { corpId: 98000001, join: true, leave: false, crowd: 2, joinCrowd: 2, npc: false, joinAt: t },
      {
        corpId: 98000001,
        join: false,
        leave: true,
        crowd: 4,
        leaveCrowd: 4,
        npc: false,
        leaveAt: t + 90 * 86_400,
      },
    ];
    expect(scoreAlt({ ...base, syncEvents: one }).score).toBe(scoreAlt({ ...base, syncEvents: two }).score);
  });
});

describe("friends are not alts, alts follow", () => {
  const t = 1_400_000_000;
  const moves = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      corpId: 98000001 + i,
      join: true,
      leave: i === 0,
      crowd: 2,
      npc: false,
      joinTight: true,
      leaveTight: i === 0 ? true : undefined,
      joinAt: t + i * 200 * 86_400,
      leaveAt: i === 0 ? t + 100 * 86_400 : undefined,
    }));

  it("a few moves together count less when the careers ran apart", () => {
    // Two friends, sixteen years in player corps, in the same corp a fifth of that time.
    const friends = scoreAlt({
      ...base,
      syncEvents: moves(2),
      career: { bothDays: 5800, togetherDays: 1160, sharedCorps: 1 },
    });
    const close = scoreAlt({
      ...base,
      syncEvents: moves(2),
      career: { bothDays: 5800, togetherDays: 4000, sharedCorps: 1 },
    });
    expect(friends.signals.find((s) => s.key === "sync")?.points ?? 0).toBeLessThan(
      (close.signals.find((s) => s.key === "sync")?.points ?? 0) * 0.75,
    );
    expect(friends.signals.find((s) => s.key === "sync")?.detail).toMatch(/separate corps/);
    expect(altListed(friends)).toBe(false);
  });

  it("the same corps along the way count from four on", () => {
    const career = (sharedCorps: number) => ({ bothDays: 5000, togetherDays: 3500, sharedCorps });
    const once = moves(1);
    expect(
      scoreAlt({ ...base, syncEvents: once, career: career(3) }).signals.map((s) => s.key),
    ).not.toContain("path");
    const four = scoreAlt({ ...base, syncEvents: once, career: career(4) }).signals.find(
      (s) => s.key === "path",
    );
    const many = scoreAlt({ ...base, syncEvents: once, career: career(9) }).signals.find(
      (s) => s.key === "path",
    );
    expect(four?.points).toBeGreaterThan(0);
    expect(many?.points).toBe(15);
    // The path alone lists nobody.
    expect(altListed(scoreAlt({ ...base, career: career(9) }))).toBe(false);
  });

  it("a friend following from corp to corp, never within minutes, counts little", () => {
    const career = { bothDays: 5600, togetherDays: 4600, sharedCorps: 6 };
    const follow = Array.from({ length: 2 }, (_, i) => ({
      corpId: 98000001 + i,
      join: true,
      leave: false,
      crowd: 2,
      npc: false,
      joinTight: false,
      joinAt: t + i * 200 * 86_400,
    }));
    const r = scoreAlt({
      ...base,
      syncEvents: follow,
      career,
      birthdayDeltaDays: 1.1,
      // Two friends' corp of two, for two and a half months.
      sharedCorps: [{ corpId: 98000009, corpName: "Friends", members: 2, overlapDays: 77, role: "creator" }],
    });
    const path = r.signals.find((s) => s.key === "path");
    expect(path?.points).toBeLessThan(6);
    expect(path?.detail).toMatch(/never moving within minutes/);
    expect(altListed(r)).toBe(false);
  });

  it("a follower through five corps, moving within minutes, is listed", () => {
    const r = scoreAlt({
      ...base,
      syncEvents: moves(3),
      career: { bothDays: 5700, togetherDays: 4200, sharedCorps: 5 },
      sharedCorps: [
        {
          corpId: 98000009,
          corpName: "Main corp",
          members: 15,
          peers: 16,
          passed: 20,
          overlapDays: 3800,
          role: "ceo",
        },
      ],
    });
    expect(r.score).toBeGreaterThanOrEqual(ALT_MIN_SCORE);
  });
});

describe("careerOverlap", () => {
  it("counts the different corps shared for at least a week", () => {
    const d = 86_400;
    const a = [
      { corporationId: 98000001, start: 0, end: 30 * d },
      { corporationId: 98000002, start: 30 * d, end: 60 * d },
      { corporationId: 98000003, start: 60 * d, end: 61 * d },
      { corporationId: 1_000_125, start: 61 * d, end: 90 * d },
    ];
    const b = [
      { corporationId: 98000001, start: 10 * d, end: 30 * d },
      { corporationId: 98000002, start: 30 * d, end: 60 * d },
      { corporationId: 98000003, start: 60 * d, end: 61 * d },
      { corporationId: 1_000_125, start: 61 * d, end: 90 * d },
    ];
    // The one-day corp is too brief, the NPC corp no player corp.
    expect(careerOverlap(a, b, 100 * d).sharedCorps).toBe(2);
  });
});

describe("corp mates fly together", () => {
  const sig = (key: "corp" | "sync" | "path" | "killmails" | "nearby" | "name", points: number) => ({
    key,
    label: key,
    points,
    max: SIGNAL_MAX[key],
    detail: "",
  });

  it("flying together adds no kind of evidence next to a shared corp", () => {
    expect(evidenceKinds([sig("corp", 22), sig("killmails", 6), sig("nearby", 6)])).toBe(1);
    expect(altListed({ score: 34, signals: [sig("corp", 22), sig("killmails", 6), sig("nearby", 6)] })).toBe(
      false,
    );
  });

  it("but does next to a similar name", () => {
    expect(evidenceKinds([sig("name", 23), sig("nearby", 6)])).toBe(2);
  });

  it("counts the shared corps once: as the path, not again as more small corps", () => {
    const corps = [
      { corpId: 1, corpName: "A", members: 7, overlapDays: 30, role: "creator" as const },
      { corpId: 2, corpName: "B", members: 5, overlapDays: 200, role: null },
    ];
    const onPath = scoreAlt({
      ...base,
      sharedCorps: corps,
      career: { bothDays: 3000, togetherDays: 2000, sharedCorps: 4 },
    });
    const offPath = scoreAlt({
      ...base,
      sharedCorps: corps,
      career: { bothDays: 3000, togetherDays: 2000, sharedCorps: 2 },
    });
    const corpPts = (r: typeof onPath) => r.signals.find((s) => s.key === "corp")?.points ?? 0;
    expect(corpPts(onPath)).toBeLessThan(corpPts(offPath));
  });
});

describe("a fleet named after one scheme, brought into the corp its founder runs", () => {
  // Havok-X1H-L001 founded X1H Tactical Response (43 members); ten months later a set of ten,
  // Havok-X1B-PS021 … PS030, was created in half an hour and joined it in the same minute.
  const fleet = (set: number | undefined, role: "ceo" | "creator" | null = "ceo") => ({
    corpId: 98827417,
    corpName: "X1H Tactical Response",
    members: 43,
    overlapDays: 0.1,
    role,
    ...(set ? { set } : {}),
  });
  const founder: AltFeatures = {
    ...base,
    nameA: "Havok-X1H-L001",
    nameB: "Havok-X1B-PS021",
    birthdayDeltaDays: 302,
    sameCorp: true,
    commonNameParts: new Set(["havok"]),
  };

  it("reads both names as one scheme, not as a series or a shared common word", () => {
    const n = nameSimilarity("Havok-X1H-L001", "Havok-X1B-PS021", new Set(["havok"]));
    expect(n.kind).toBe("scheme");
    expect(n.value).toBe(0.5);
    // The same series stays a series.
    expect(nameSimilarity("Havok-X1H-L001", "Havok-X1H-L023").kind).toBe("series");
  });

  it("asks for a template: codes and a numbered last part, not words", () => {
    const scheme = (a: string, b: string) => sameScheme(nameParts(a), nameParts(b));
    expect(scheme("Havok-X1H-L001", "Havok-X1H-PS021")).toBe(true);
    expect(scheme("Havok-X1H-L001", "Havok-X1B-PS021")).toBe(true);
    // Codes two characters apart, or of another length.
    expect(scheme("Havok-X1H-L001", "Havok-Y2B-PS021")).toBe(false);
    expect(scheme("Havok-X1H-L001", "Havok-X12H-L021")).toBe(false);
    // Plain words between, another leading word, numbers of another width, no number at all.
    expect(scheme("Havok Red 001", "Havok Rod 021")).toBe(false);
    expect(scheme("Havok-X1H-L001", "Chaos-X1H-L021")).toBe(false);
    expect(scheme("Havok-X1H-L001", "Havok-X1B-PS21")).toBe(false);
    expect(scheme("Havok-X1H-L001", "Havok-X1B-Yieldmaster")).toBe(false);
    expect(scheme("John Doe 001", "John Dee 042")).toBe(false);
  });

  it("lists the founder once the set joined the corp they run", () => {
    const r = scoreAlt({ ...founder, sharedCorps: [fleet(10)] });
    expect(r.signals.map((s) => s.key)).toEqual(expect.arrayContaining(["name", "batch", "corp"]));
    expect(r.signals.find((s) => s.key === "corp")?.label).toBe("Set joined their corp");
    expect(altListed(r)).toBe(true);
    expect(r.score).toBeLessThan(55);
  });

  it("does not list them without the set joining, or without a scheme", () => {
    // Only joined the corp, alone: a recruit with a similar name.
    expect(altListed(scoreAlt({ ...founder, sharedCorps: [fleet(undefined)] }))).toBe(false);
    // Neither CEO nor creator: a fleet joining someone else's corp.
    expect(altListed(scoreAlt({ ...founder, sharedCorps: [fleet(10, null)] }))).toBe(false);
    // A set joining the corp of a player with an unrelated name.
    const other = scoreAlt({ ...founder, nameA: "Kraygorn Maulerant", sharedCorps: [fleet(10)] });
    expect(altListed(other)).toBe(false);
  });

  it("lists the founder's own series as soon as it joins too", () => {
    const r = scoreAlt({ ...founder, nameB: "Havok-X1H-L023", sharedCorps: [fleet(10)] });
    expect(altListed(r)).toBe(true);
    // Not yet: the name alone, numbers 22 apart.
    expect(altListed(scoreAlt({ ...founder, nameB: "Havok-X1H-L023", sameCorp: false }))).toBe(false);
  });
});
