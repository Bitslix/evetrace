/**
 * Skill point floor.
 *
 * Skill points are not on killmails, but every ship, weapon and fitted module needs its required
 * skills, and every skill needs its own prerequisites. The SP of that closure is a hard lower bound
 * for what the pilot had trained (or injected) when the killmail happened.
 */

/** Dogma attribute pairs on a type: required skill type id → required level. */
export const REQUIRED_SKILL_ATTRS: readonly (readonly [skillAttr: number, levelAttr: number])[] = [
  [182, 277],
  [183, 278],
  [184, 279],
  [1285, 1286],
  [1289, 1287],
  [1290, 1288],
];

/** Dogma attribute of a skill: its rank (training time multiplier, `skillTimeConstant`). */
export const SKILL_RANK_ATTR = 275;

/** Skill points needed for each level at rank 1, cumulative. Multiply by the rank. */
export const SP_PER_LEVEL = [0, 250, 1415, 8000, 45255, 256000] as const;

export type SkillRequirement = [skillId: number, level: number];

/** Direct required skills of a type, read from its dogma attributes (attribute id → value). */
export function requiredSkillsFromDogma(attrs: Map<number, number>): SkillRequirement[] {
  const out: SkillRequirement[] = [];
  for (const [skillAttr, levelAttr] of REQUIRED_SKILL_ATTRS) {
    const skillId = Math.round(attrs.get(skillAttr) ?? 0);
    const level = Math.round(attrs.get(levelAttr) ?? 0);
    if (skillId > 0 && level >= 1) out.push([skillId, Math.min(level, 5)]);
  }
  return out;
}

export interface SkillData {
  /** typeId → direct required skills. Skills are types too, so this holds their prerequisites. */
  requirements: Map<number, SkillRequirement[]>;
  /** skillId → rank */
  ranks: Map<number, number>;
}

/**
 * Every skill needed to use all of `typeIds`, with the highest level required anywhere, including
 * prerequisites of prerequisites. A skill's prerequisites do not depend on its level, so each skill
 * is expanded once; that also ends cycles.
 */
export function skillClosure(typeIds: Iterable<number>, d: SkillData): Map<number, number> {
  const out = new Map<number, number>();
  const stack: SkillRequirement[] = [];
  const push = (owner: number) => {
    for (const r of d.requirements.get(owner) ?? []) if (r[0] !== owner) stack.push(r);
  };
  for (const t of typeIds) push(t);
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [skill, level] = next;
    const had = out.get(skill);
    if (had !== undefined && had >= level) continue;
    out.set(skill, level);
    if (had === undefined) push(skill);
  }
  return out;
}

/** Sum of the cumulative SP of every (skill, level) in the closure. Skills without a known rank count 0. */
export function minSkillPoints(closure: Map<number, number>, d: SkillData): number {
  let sp = 0;
  for (const [skill, level] of closure) {
    const rank = d.ranks.get(skill);
    if (rank === undefined) continue;
    sp += Math.round(rank * (SP_PER_LEVEL[Math.max(0, Math.min(5, level))] ?? 0));
  }
  return sp;
}

export interface SkillFloor {
  minSp: number;
  skillCount: number;
  /** The type whose own requirements are worth the most SP (null when nothing needs a skill). */
  topTypeId: number | null;
  /** Types `known` says nothing about: their requirements are missing from the result. */
  unknownTypes: number;
  /** Skills in the closure without a rank: they add nothing to `minSp`. */
  unknownSkills: number;
}

/**
 * Lower bound for one pilot's skill points from the types seen with them. `known` tells types
 * without required skills (fine) apart from types with no data at all (unknown); by default a type
 * is known when it has requirements.
 */
export function estimateSkillFloor(
  typeIds: Iterable<number>,
  d: SkillData,
  known: (typeId: number) => boolean = (id) => d.requirements.has(id),
): SkillFloor {
  const types = [...new Set(typeIds)];
  const closure = skillClosure(types, d);
  let topTypeId: number | null = null;
  let topSp = 0;
  let unknownTypes = 0;
  for (const t of types) {
    if (!known(t)) {
      unknownTypes++;
      continue;
    }
    const sp = minSkillPoints(skillClosure([t], d), d);
    if (sp > topSp || (sp === topSp && sp > 0 && topTypeId !== null && t < topTypeId)) {
      topSp = sp;
      topTypeId = t;
    }
  }
  let unknownSkills = 0;
  for (const s of closure.keys()) if (!d.ranks.has(s)) unknownSkills++;
  return {
    minSp: minSkillPoints(closure, d),
    skillCount: closure.size,
    topTypeId,
    unknownTypes,
    unknownSkills,
  };
}
