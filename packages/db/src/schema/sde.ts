import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Static Data Export (CCP). Filled by the `sde-import` worker job. */

export const sdeRegions = sqliteTable("sde_regions", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
});

export const sdeConstellations = sqliteTable("sde_constellations", {
  id: integer("id").primaryKey(),
  regionId: integer("region_id").notNull(),
  name: text("name").notNull(),
});

export const sdeSystems = sqliteTable(
  "sde_systems",
  {
    id: integer("id").primaryKey(),
    constellationId: integer("constellation_id").notNull(),
    regionId: integer("region_id").notNull(),
    name: text("name").notNull(),
    security: real("security").notNull(),
  },
  (t) => [index("sde_systems_region_idx").on(t.regionId)],
);

export const sdeCategories = sqliteTable("sde_categories", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
});

export const sdeGroups = sqliteTable("sde_groups", {
  id: integer("id").primaryKey(),
  categoryId: integer("category_id").notNull(),
  name: text("name").notNull(),
});

export const sdeTypes = sqliteTable(
  "sde_types",
  {
    id: integer("id").primaryKey(),
    groupId: integer("group_id").notNull(),
    name: text("name").notNull(),
  },
  (t) => [index("sde_types_group_idx").on(t.groupId)],
);

export const sdeFactions = sqliteTable("sde_factions", {
  id: integer("id").primaryKey(),
  name: text("name").notNull(),
  corporationId: integer("corporation_id"),
});

/**
 * Ships, modules, charges and drones an alpha clone cannot use: at least one required skill is above
 * the highest alpha level of any race (cloneGrades). Derived from typeDogma during `sde-import`.
 */
export const sdeOmegaTypes = sqliteTable("sde_omega_types", {
  typeId: integer("type_id").primaryKey(),
  skillId: integer("skill_id").notNull(),
  level: integer("level").notNull(),
  alphaLevel: integer("alpha_level").notNull(),
});

/** Direct required skills of every type that has any (typeDogma), skills included (= prerequisites). */
export const sdeTypeSkills = sqliteTable(
  "sde_type_skills",
  {
    typeId: integer("type_id").notNull(),
    skillId: integer("skill_id").notNull(),
    level: integer("level").notNull(),
  },
  (t) => [primaryKey({ columns: [t.typeId, t.skillId] })],
);

/** Rank (training time multiplier, dogma attribute 275) of every skill. */
export const sdeSkillRanks = sqliteTable("sde_skill_ranks", {
  skillId: integer("skill_id").primaryKey(),
  rank: real("rank").notNull(),
});
