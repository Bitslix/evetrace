import type { SkillRequirement } from "@evetrace/analysis";
import { SKILL_RANK_ATTR } from "@evetrace/analysis";
import type { Db } from "@evetrace/db";
import { kvGet, kvSet } from "../lib/kv";
import { fetchRetry } from "./zkill";

/**
 * EVE Ref reference data (https://docs.everef.net/datasets/reference-data): fallback for type ids
 * the current SDE no longer has (removed or renamed items on old killmails). Answers are cached
 * for good in kv_cache, a 404 included, so each type is asked for at most once.
 */
const BASE = "https://ref-data.everef.net";

export type EverefType =
  | { missing: true }
  | { missing?: false; skills: SkillRequirement[]; rank: number | null };

interface RefType {
  required_skills?: Record<string, number>;
  dogma_attributes?: Record<string, { attribute_id: number; value: number }>;
}

export async function everefType(db: Db, typeId: number): Promise<EverefType> {
  const key = `everef:type:${typeId}`;
  const cached = kvGet<EverefType>(db, key);
  if (cached) return cached;
  // Paced and rate-limit aware via the host gate; HostThrottledError reaches the runner (defer).
  const res = await fetchRetry(`${BASE}/types/${typeId}`);
  let out: EverefType;
  if (res.status === 404) out = { missing: true };
  else if (!res.ok) throw new Error(`EVE Ref type ${typeId}: HTTP ${res.status}`);
  else {
    const body = (await res.json()) as RefType;
    const skills: SkillRequirement[] = Object.entries(body.required_skills ?? {})
      .map(([id, level]): SkillRequirement => [Number(id), Math.min(5, Math.round(level))])
      .filter(([id, level]) => id > 0 && level >= 1);
    const rank = body.dogma_attributes?.[String(SKILL_RANK_ATTR)]?.value;
    out = { skills, rank: rank && rank > 0 ? rank : null };
  }
  kvSet(db, key, out);
  return out;
}
