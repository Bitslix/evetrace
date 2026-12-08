import { describe, expect, it } from "vitest";
import {
  estimateSkillFloor,
  minSkillPoints,
  requiredSkillsFromDogma,
  type SkillData,
  type SkillRequirement,
  skillClosure,
} from "./skill-floor";

function data(reqs: Record<number, SkillRequirement[]>, ranks: Record<number, number>): SkillData {
  return {
    requirements: new Map(Object.entries(reqs).map(([k, v]) => [Number(k), v])),
    ranks: new Map(Object.entries(ranks).map(([k, v]) => [Number(k), v])),
  };
}

describe("requiredSkillsFromDogma", () => {
  it("reads the attribute pairs and rounds dogma floats", () => {
    const attrs = new Map([
      [182, 3329.0],
      [277, 1.0],
      [183, 3300.0000001],
      [278, 3],
      [184, 3301],
      [279, 0], // level 0 means no requirement
    ]);
    expect(requiredSkillsFromDogma(attrs)).toEqual([
      [3329, 1],
      [3300, 3],
    ]);
  });
});

describe("skillClosure / minSkillPoints", () => {
  it("one rank 1 skill at level 1 is 250 SP", () => {
    const d = data({ 1: [[100, 1]] }, { 100: 1 });
    const c = skillClosure([1], d);
    expect(c).toEqual(new Map([[100, 1]]));
    expect(minSkillPoints(c, d)).toBe(250);
  });

  it("follows prerequisites of prerequisites", () => {
    // ship 1 needs skill 100 L3; 100 needs 101 L4; 101 needs 102 L1
    const d = data({ 1: [[100, 3]], 100: [[101, 4]], 101: [[102, 1]] }, { 100: 2, 101: 1, 102: 3 });
    expect(skillClosure([1], d)).toEqual(
      new Map([
        [100, 3],
        [101, 4],
        [102, 1],
      ]),
    );
    expect(minSkillPoints(skillClosure([1], d), d)).toBe(2 * 8000 + 45255 + 3 * 250);
  });

  it("keeps the highest level any type asks for", () => {
    const d = data({ 1: [[100, 2]], 2: [[100, 5]], 3: [[100, 1]] }, { 100: 1 });
    expect(skillClosure([1, 2, 3], d).get(100)).toBe(5);
    expect(minSkillPoints(skillClosure([1, 2, 3], d), d)).toBe(256000);
  });

  it("raises a prerequisite's level when a later type needs more of it", () => {
    const d = data({ 1: [[100, 1]], 100: [[101, 1]], 2: [[101, 4]] }, { 100: 1, 101: 1 });
    expect(skillClosure([1, 2], d)).toEqual(
      new Map([
        [100, 1],
        [101, 4],
      ]),
    );
  });

  it("survives cycles and self references", () => {
    const d = data(
      {
        1: [[100, 1]],
        100: [
          [101, 2],
          [100, 5],
        ],
        101: [[100, 3]],
      },
      { 100: 1, 101: 1 },
    );
    const c = skillClosure([1], d);
    expect(c).toEqual(
      new Map([
        [100, 3],
        [101, 2],
      ]),
    );
  });

  it("counts a skill without rank as 0 SP", () => {
    const d = data(
      {
        1: [
          [100, 1],
          [200, 5],
        ],
      },
      { 100: 1 },
    );
    expect(minSkillPoints(skillClosure([1], d), d)).toBe(250);
  });
});

describe("estimateSkillFloor", () => {
  const d = data(
    {
      1: [[100, 1]],
      2: [
        [100, 4],
        [101, 3],
      ],
      100: [],
      101: [[100, 2]],
    },
    { 100: 1, 101: 3 },
  );

  it("sums the closure and names the biggest contributor", () => {
    const f = estimateSkillFloor([1, 2, 2], d);
    expect(f.minSp).toBe(45255 + 3 * 8000);
    expect(f.skillCount).toBe(2);
    expect(f.topTypeId).toBe(2);
    expect(f.unknownTypes).toBe(0);
    expect(f.unknownSkills).toBe(0);
  });

  it("counts unknown types and skills", () => {
    const withMissing = data(
      {
        1: [
          [100, 1],
          [300, 2],
        ],
      },
      { 100: 1 },
    );
    const f = estimateSkillFloor([1, 999], withMissing);
    expect(f.unknownTypes).toBe(1);
    expect(f.unknownSkills).toBe(1);
    expect(f.minSp).toBe(250);
  });

  it("treats types the caller knows as requirement-free", () => {
    const f = estimateSkillFloor([670], d, (id) => id === 670);
    expect(f).toEqual({ minSp: 0, skillCount: 0, topTypeId: null, unknownTypes: 0, unknownSkills: 0 });
  });
});
