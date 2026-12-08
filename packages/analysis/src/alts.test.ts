import { describe, expect, it } from "vitest";
import {
  ACTIVITY_ONLY_CAP,
  ALT_MIN_SCORE,
  type AltFeatures,
  altLevel,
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
  corpLink: null,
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
    expect(r.signals.map((s) => s.key).sort()).toEqual(["creation", "killmails", "name", "sync"]);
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
  it("splits listed scores into four steps", () => {
    expect([25, 40, 55, 75].map(altLevel)).toEqual(["weak", "moderate", "strong", "very-strong"]);
  });
});

describe("name similarity", () => {
  it("detects numbering / alt suffixes", () => {
    expect(nameSimilarity("Big Bob", "Big Bob Alt").value).toBe(1);
    expect(nameSimilarity("Big Bob", "Big Bob 2").value).toBe(1);
    expect(nameSimilarity("Alice Smith", "Bob Jones").reason).toBeNull();
    expect(levenshtein("kitten", "sitting")).toBe(3);
  });
});
