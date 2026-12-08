const DAY = 86_400;

/** Recent pace: this many player corps joined within 12 months. */
export const HOPPER_RECENT_STINTS = 5;
/** Whole career: this many different player corps … */
export const HOPPER_CAREER_CORPS = 25;
/** … with a typical (median) stay shorter than this. */
export const HOPPER_CAREER_MEDIAN_DAYS = 90;

export interface HopperStint {
  corporationId: number;
  /** Unix seconds. */
  start: number;
  /** Unix seconds; null while the stint is open. */
  end: number | null;
  npc: boolean;
}

export interface HopperVerdict {
  /** Which pattern matched; "recent" wins when both do. */
  reason: "recent" | "career";
  /** Player corps joined within the last 12 months. */
  recent: number;
  /** Different player corps over the whole history. */
  corps: number;
  /** Median player-corp stay in days. */
  medianDays: number;
}

/**
 * Flags a corp hopper from the player-corp part of a history: either a fast recent pace, or a long
 * career spent in many different corps with short stays (someone who hopped for years and has gone
 * quiet lately is still a hopper). NPC corps never count.
 */
export function corpHopper(stints: HopperStint[], now: number): HopperVerdict | null {
  const player = stints.filter((s) => !s.npc);
  if (player.length === 0) return null;
  const recent = player.filter((s) => s.start > now - 365 * DAY).length;
  const corps = new Set(player.map((s) => s.corporationId)).size;
  const stays = player.map((s) => (s.end ?? now) - s.start).sort((a, b) => a - b);
  const medianDays = (stays[Math.floor(stays.length / 2)] ?? 0) / DAY;
  if (recent >= HOPPER_RECENT_STINTS) return { reason: "recent", recent, corps, medianDays };
  if (corps >= HOPPER_CAREER_CORPS && medianDays < HOPPER_CAREER_MEDIAN_DAYS)
    return { reason: "career", recent, corps, medianDays };
  return null;
}

/** One-line explanation for a badge tooltip. */
export function hopperHint(v: HopperVerdict): string {
  const stay =
    v.medianDays < 1
      ? "under a day"
      : v.medianDays < 14
        ? `${Math.round(v.medianDays)} days`
        : `${Math.round(v.medianDays / 7)} weeks`;
  return v.reason === "recent"
    ? `${v.recent} player corporations joined within the last 12 months.`
    : `${v.corps} different player corporations, typically staying ${stay}.`;
}
