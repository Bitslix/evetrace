/** Doomheim: NPC corp that biomassed/recycled characters are moved to. */
export const DOOMHEIM_CORP_ID = 1000001;

/** Player corporations start at this id; everything below is an NPC corp. */
export const NPC_CORP_MAX_ID = 1999999;

/** Ids below this are not real entities (the original EVE Who skipped them on insert). */
export const MIN_ENTITY_ID = 10000;

export type EntityType = "character" | "corporation" | "alliance";

export function isNpcCorp(corporationId: number): boolean {
  return corporationId > 0 && corporationId <= NPC_CORP_MAX_ID;
}

/**
 * Classify an EVE id by its numeric range.
 * See https://developers.eveonline.com/docs/guides/id-ranges/
 */
export function guessEntityType(id: number): EntityType | "unknown" {
  if (id >= 90_000_000 && id < 98_000_000) return "character";
  if (id >= 2_100_000_000 && id < 2_147_483_647) return "character";
  if (id >= 3_000_000 && id < 4_000_000) return "character"; // NPC agents
  if (id >= 1_000_000 && id < 2_000_000) return "corporation";
  if (id >= 98_000_000 && id < 99_000_000) return "corporation";
  if (id >= 99_000_000 && id < 100_000_000) return "alliance";
  return "unknown";
}

export const IMAGE_BASE = "https://images.evetech.net";

export function portraitUrl(characterId: number, size: 32 | 64 | 128 | 256 | 512 = 128): string {
  return `${IMAGE_BASE}/characters/${characterId}/portrait?size=${size}`;
}

export function corpLogoUrl(corporationId: number, size: 32 | 64 | 128 | 256 = 128): string {
  return `${IMAGE_BASE}/corporations/${corporationId}/logo?size=${size}`;
}

export function allianceLogoUrl(allianceId: number, size: 32 | 64 | 128 = 128): string {
  return `${IMAGE_BASE}/alliances/${allianceId}/logo?size=${size}`;
}

export function typeIconUrl(typeId: number, size: 32 | 64 = 64): string {
  return `${IMAGE_BASE}/types/${typeId}/icon?size=${size}`;
}
