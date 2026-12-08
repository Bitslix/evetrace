export type ZkillEntity = { kind: "character" | "corporation" | "alliance"; id: number };

/**
 * zKillboard page for one entity and one UTC month, optionally only kills or only losses.
 * Format checked against the live site: /character/{id}/losses/year/2026/month/11/
 */
export function zkillMonthUrl(
  entity: ZkillEntity,
  year: number,
  month: number,
  side?: "kills" | "losses",
): string {
  return `https://zkillboard.com/${entity.kind}/${entity.id}/${side ? `${side}/` : ""}year/${year}/month/${month}/`;
}

/** Same, from a "YYYY-MM" label. */
export function zkillMonthUrlFromLabel(entity: ZkillEntity, label: string, side?: "kills" | "losses") {
  const [y, m] = label.split("-").map(Number);
  return y && m ? zkillMonthUrl(entity, y, m, side) : null;
}
