import { describe, expect, it } from "vitest";
import { isFittedFlag, omegaOnlyTypes } from "./omega";

const grades = [
  {
    skills: [
      { typeID: 3335, level: 4 },
      { typeID: 3300, level: 5 },
    ],
  }, // e.g. Amarr Cruiser 4
  {
    skills: [
      { typeID: 3335, level: 3 },
      { typeID: 3332, level: 4 },
    ],
  },
];
const dogma = (key: number, ...pairs: [number, number][]) => ({
  _key: key,
  dogmaAttributes: pairs.flatMap(([skill, level], i) => {
    const [s, l] = [
      [182, 277],
      [183, 278],
      [184, 279],
    ][i] as [number, number];
    return [
      { attributeID: s, value: skill },
      { attributeID: l, value: level },
    ];
  }),
});

describe("omegaOnlyTypes", () => {
  it("uses the highest alpha level of any race", () => {
    const out = omegaOnlyTypes(grades, [dogma(1, [3335, 4])], new Set([1]));
    expect(out).toEqual([]);
  });

  it("flags a type whose skill is above every alpha limit or not alpha at all", () => {
    const out = omegaOnlyTypes(
      grades,
      [dogma(1, [3335, 5]), dogma(2, [3300, 1], [12096, 1]), dogma(3, [3300, 5])],
      new Set([1, 2, 3]),
    );
    expect(out).toEqual([
      { typeId: 1, skillId: 3335, level: 5, alphaLevel: 4 },
      { typeId: 2, skillId: 12096, level: 1, alphaLevel: 0 },
    ]);
  });

  it("ignores types outside the wanted categories", () => {
    expect(omegaOnlyTypes(grades, [dogma(9, [12096, 5])], new Set([1]))).toEqual([]);
  });
});

describe("isFittedFlag", () => {
  it("counts slots, rigs and subsystems but not cargo or drone bay", () => {
    expect([11, 27, 34, 92, 125].every(isFittedFlag)).toBe(true);
    expect([5, 87, 133].some(isFittedFlag)).toBe(false);
  });
});
