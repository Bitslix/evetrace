import {
  requiredSkillsFromDogma,
  SKILL_RANK_ATTR,
  type SkillData,
  type SkillRequirement,
} from "@evetrace/analysis";
import type { Db } from "@evetrace/db";
import { kvGet } from "../lib/kv";
import type { TypeDogma } from "./omega";

/** Category of skills in the SDE. */
const SKILL_CATEGORY = 16;

/**
 * Replace sde_type_skills (direct required skills of every type that has any, skills included) and
 * sde_skill_ranks (attribute 275 of every skill). Expects sde_types / sde_groups of the same build.
 */
export function storeSkillData(db: Db, dogma: TypeDogma[]): { typeSkills: number; skillRanks: number } {
  const c = db.$client;
  const skillIds = new Set(
    (
      c
        .prepare(
          `select t.id from sde_types t join sde_groups g on g.id = t.group_id where g.category_id = ${SKILL_CATEGORY}`,
        )
        .all() as { id: number }[]
    ).map((r) => r.id),
  );
  const reqRows: [number, number, number][] = [];
  const rankRows: [number, number][] = [];
  for (const t of dogma) {
    if (!t.dogmaAttributes) continue;
    const attrs = new Map(t.dogmaAttributes.map((a) => [a.attributeID, a.value]));
    for (const [skillId, level] of requiredSkillsFromDogma(attrs)) reqRows.push([t._key, skillId, level]);
    const rank = attrs.get(SKILL_RANK_ATTR);
    if (skillIds.has(t._key) && rank !== undefined && rank > 0) rankRows.push([t._key, rank]);
  }
  const insReq = c.prepare(
    // A type listing the same skill twice keeps the higher level.
    `insert into sde_type_skills (type_id, skill_id, level) values (?, ?, ?)
     on conflict do update set level = max(level, excluded.level)`,
  );
  const insRank = c.prepare("insert into sde_skill_ranks (skill_id, rank) values (?, ?)");
  c.transaction(() => {
    c.prepare("delete from sde_type_skills").run();
    c.prepare("delete from sde_skill_ranks").run();
    for (const r of reqRows) insReq.run(...r);
    for (const r of rankRows) insRank.run(...r);
  })();
  return { typeSkills: reqRows.length, skillRanks: rankRows.length };
}

export function sdeBuild(db: Db): number | null {
  return kvGet<{ build: number }>(db, "sde:build")?.build ?? null;
}

let cache: { build: number | null; data: SkillData } | null = null;

/**
 * Required skills and ranks from the SDE tables, loaded once per process (a few ten thousand rows)
 * and again after an SDE import changed `sde:build`. Treat the result as read-only.
 */
export function loadSkillData(db: Db): SkillData {
  const build = sdeBuild(db);
  if (cache && cache.build === build) return cache.data;
  const c = db.$client;
  const requirements = new Map<number, SkillRequirement[]>();
  for (const r of c.prepare("select type_id, skill_id, level from sde_type_skills").iterate() as Iterable<{
    type_id: number;
    skill_id: number;
    level: number;
  }>) {
    const list = requirements.get(r.type_id);
    if (list) list.push([r.skill_id, r.level]);
    else requirements.set(r.type_id, [[r.skill_id, r.level]]);
  }
  const ranks = new Map<number, number>();
  for (const r of c.prepare("select skill_id, rank from sde_skill_ranks").iterate() as Iterable<{
    skill_id: number;
    rank: number;
  }>)
    ranks.set(r.skill_id, r.rank);
  cache = { build, data: { requirements, ranks } };
  return cache.data;
}

/** For tests: forget the process cache. */
export function resetSkillDataCache(): void {
  cache = null;
}
