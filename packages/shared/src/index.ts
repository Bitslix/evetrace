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

/**
 * A name as EVE allows it, for an exact lookup on ESI (`POST /universe/ids/`): 3 to 50 characters
 * (pilots up to 37, corporations and alliances up to 50) of letters, digits, spaces, `'`, `.`, `-`
 * and `_`, outer spaces trimmed and inner runs collapsed. Anything else: null.
 */
export function lookupName(input: string): string | null {
  const name = input.normalize("NFKC").trim().replace(/\s+/g, " ");
  return /^[\p{L}\p{N}' .\-_]{3,50}$/u.test(name) ? name : null;
}

/** kv_cache key of an ESI name lookup; EVE names are unique regardless of case. */
export const nameLookupKey = (name: string) => `name-lookup:${name.toLowerCase()}`;

/** What a name lookup found: every pilot, corporation and alliance by exactly that name. */
export interface NameLookup {
  at: number;
  hits: { kind: EntityType; id: number; name: string }[];
}

/** EVE SSO `state`: 32 url-safe characters, made by the web app's login route. */
export const isSsoState = (s: string) => /^[\w-]{32}$/.test(s);

/** kv_cache key of the outcome of one EVE SSO login ("Verify me"). */
export const ssoVerifyKey = (state: string) => `sso-verify:${state}`;

/** How an EVE SSO login ended: the linked pilot, or why it failed. */
export type SsoVerifyResult = { at: number } & ({ characterId: number; name?: string } | { error: string });

/** kv_cache key of the in-game event running now, read from EVE Online's news feed. */
export const EVE_EVENT_KEY = "eve-event";

/** An in-game event announced on eveonline.com (tag `in-game-events`), while it runs. */
export interface EveEvent {
  title: string;
  /** The article on eveonline.com. */
  link: string;
  /** Its header image (16:9), on CCP's image CDN. */
  image: string | null;
  /** Unix seconds; from "until 7 January" in the article, or two weeks after it went out. */
  endsAt: number;
}

/** What the worker found: the event, or null when none runs. */
export interface EveEventState {
  at: number;
  event: EveEvent | null;
}
