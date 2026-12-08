import type { Db } from "@evetrace/db";

/**
 * Alpha / omega evidence.
 *
 * ESI has no public clone state (only the authenticated /skills endpoint hints at it), so the one
 * public signal is a killmail: a ship, weapon or fitted module that needs a skill above the alpha
 * limit proves the pilot was omega at that moment. Nothing on a killmail proves alpha.
 */

/** dogma attribute pairs: required skill type id → required level */
const REQUIRED_SKILLS: [skill: number, level: number][] = [
  [182, 277],
  [183, 278],
  [184, 279],
  [1285, 1286],
  [1289, 1287],
  [1290, 1288],
];

/** Ship, module, charge, drone, fighter. */
export const OMEGA_CATEGORIES = [6, 7, 8, 18, 87];

/** Inventory flags of fitted slots: low/mid/high 11–34, rigs 92–99, subsystems 125–132. */
export const isFittedFlag = (flag: number) =>
  (flag >= 11 && flag <= 34) || (flag >= 92 && flag <= 99) || (flag >= 125 && flag <= 132);

export interface CloneGrade {
  skills: { typeID: number; level: number }[];
}
export interface TypeDogma {
  _key: number;
  dogmaAttributes?: { attributeID: number; value: number }[];
}
export interface OmegaType {
  typeId: number;
  skillId: number;
  level: number;
  alphaLevel: number;
}

/**
 * Types whose required skills exceed what any alpha clone can train. Alpha limits are taken as the
 * highest level over all racial grades, so a type counts only if no alpha at all can use it.
 */
export function omegaOnlyTypes(
  grades: CloneGrade[],
  dogma: Iterable<TypeDogma>,
  typeIds: Set<number>,
): OmegaType[] {
  const alpha = new Map<number, number>();
  for (const g of grades)
    for (const s of g.skills) alpha.set(s.typeID, Math.max(alpha.get(s.typeID) ?? 0, s.level));

  const out: OmegaType[] = [];
  for (const t of dogma) {
    if (!typeIds.has(t._key) || !t.dogmaAttributes) continue;
    const attrs = new Map(t.dogmaAttributes.map((a) => [a.attributeID, a.value]));
    let worst: OmegaType | null = null;
    for (const [skillAttr, levelAttr] of REQUIRED_SKILLS) {
      const skillId = attrs.get(skillAttr);
      const level = attrs.get(levelAttr) ?? 0;
      if (!skillId || level < 1) continue;
      const alphaLevel = alpha.get(skillId) ?? 0;
      const gap = level - alphaLevel;
      if (gap > 0 && (!worst || gap > worst.level - worst.alphaLevel))
        worst = { typeId: t._key, skillId, level, alphaLevel };
    }
    if (worst) out.push(worst);
  }
  return out;
}

/** Replace sde_omega_types. Expects sde_types / sde_groups of the same build to be imported already. */
export function storeOmegaTypes(db: Db, grades: CloneGrade[], dogma: TypeDogma[]): number {
  const c = db.$client;
  const ids = new Set(
    (
      c
        .prepare(
          `select t.id from sde_types t join sde_groups g on g.id = t.group_id
           where g.category_id in (${OMEGA_CATEGORIES.join(",")})`,
        )
        .all() as { id: number }[]
    ).map((r) => r.id),
  );
  const rows = omegaOnlyTypes(grades, dogma, ids);
  const insert = c.prepare(
    "insert into sde_omega_types (type_id, skill_id, level, alpha_level) values (?, ?, ?, ?)",
  );
  c.transaction(() => {
    c.prepare("delete from sde_omega_types").run();
    for (const r of rows) insert.run(r.typeId, r.skillId, r.level, r.alphaLevel);
  })();
  return rows.length;
}

/**
 * Recompute every character's latest omega evidence from stored killmails (ship flown, or weapon
 * used as attacker). Victim fittings are not stored, so those only count when a killmail is ingested.
 */
export function refreshOmegaEvidence(db: Db): number {
  return db.$client
    .prepare(
      `update characters set omega_seen_at = e.time, omega_type_id = e.type_id, omega_killmail_id = e.killmail_id
       from (
         select character_id, time, killmail_id, type_id,
                row_number() over (partition by character_id order by time desc, killmail_id desc) rn
         from (
           select p.character_id, p.time, p.killmail_id, p.ship_type_id type_id
           from killmail_participants p join sde_omega_types o on o.type_id = p.ship_type_id
           where p.character_id is not null
           union all
           select p.character_id, p.time, p.killmail_id, p.weapon_type_id
           from killmail_participants p join sde_omega_types o on o.type_id = p.weapon_type_id
           where p.character_id is not null and p.is_victim = 0
         )
       ) e
       where e.rn = 1 and characters.id = e.character_id
         and coalesce(characters.omega_seen_at, 0) <= e.time`,
    )
    .run().changes;
}

/**
 * Record omega evidence for one participant of a freshly ingested killmail. `typeIds` are the ship,
 * the weapon (attackers) and the fitted modules (victim). Older evidence never replaces newer.
 */
export function noteOmegaEvidence(
  db: Db,
  characterId: number,
  time: number,
  killmailId: number,
  typeIds: (number | undefined)[],
): void {
  const ids = [...new Set(typeIds.filter((t): t is number => !!t))];
  if (!ids.length) return;
  const hits = new Set(
    (
      db.$client
        .prepare(`select type_id from sde_omega_types where type_id in (${ids.map(() => "?").join(",")})`)
        .all(...ids) as { type_id: number }[]
    ).map((r) => r.type_id),
  );
  // First in the given order wins: the ship reads better as evidence than a module.
  const hit = ids.find((id) => hits.has(id));
  if (!hit) return;
  db.$client
    .prepare(
      `update characters set omega_seen_at = ?, omega_type_id = ?, omega_killmail_id = ?
       where id = ? and coalesce(omega_seen_at, 0) <= ?`,
    )
    .run(time, hit, killmailId, characterId, time);
}
