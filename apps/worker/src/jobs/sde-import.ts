import { kvGet, kvSet } from "../lib/kv";
import { type CloneGrade, refreshOmegaEvidence, storeOmegaTypes, type TypeDogma } from "../services/omega";
import { downloadSde, importSdeZip, latestSdeBuild, readSdeJsonl } from "../services/sde";
import { storeSkillData } from "../services/skill-estimate";
import { defineJob } from "./types";

/** Import CCP's Static Data Export (systems, regions, types, groups, factions) when a new build appears. */
export default defineJob<{ force?: boolean }>({
  type: "sde-import",
  concurrency: 1,
  schedule: "30 12 * * *", // daily after downtime; no-op when the build is unchanged
  leaseSeconds: 1800,
  async run(payload, { db, log }) {
    const ua = process.env.USER_AGENT ?? "evetrace";
    const { build, url } = await latestSdeBuild(ua);
    const current = kvGet<{ build: number }>(db, "sde:build");
    if (current?.build === build && !payload.force)
      return log(`[sde-import] build ${build} already imported`);

    log(`[sde-import] importing build ${build} (download if not cached)...`);
    const file = await downloadSde(url, build, ua);
    const counts = await importSdeZip(db, file, log);

    // Alpha limits + required skills → the types only an omega can use; then re-derive the evidence.
    const extra = await readSdeJsonl<CloneGrade & TypeDogma>(file, ["cloneGrades.jsonl", "typeDogma.jsonl"]);
    const dogma = extra.get("typeDogma.jsonl") ?? [];
    counts.sde_omega_types = storeOmegaTypes(db, extra.get("cloneGrades.jsonl") ?? [], dogma);
    log(`[sde-import] sde_omega_types: ${counts.sde_omega_types}`);
    // Required skills + ranks for the skill point floor. Estimates carry the build they were
    // computed with, so the new `sde:build` below makes them stale on the next page visit.
    const skills = storeSkillData(db, dogma);
    counts.sde_type_skills = skills.typeSkills;
    counts.sde_skill_ranks = skills.skillRanks;
    log(`[sde-import] sde_type_skills: ${skills.typeSkills}, sde_skill_ranks: ${skills.skillRanks}`);
    log(`[sde-import] omega evidence refreshed for ${refreshOmegaEvidence(db)} characters`);
    kvSet(db, "sde:build", { build, importedAt: new Date().toISOString(), counts });
    log(`[sde-import] build ${build} imported`);
  },
});
