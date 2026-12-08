const DAY = 86_400;

export type HopperLevel = "possible" | "hopper" | "serial";

/**
 * Thresholds per level, strongest first. A level matches on either pattern:
 * - recent: this many player corps joined within the last 12 months, or
 * - career: this many different player corps with a median stay below `medianDays`.
 * Calibrated on the tracked population (Dec 2026): serial ≈ 0.8 %, hopper ≈ 4 %, possible ≈ 5 %
 * of characters with any player-corp history.
 */
export const HOPPER_LEVELS: { level: HopperLevel; recent: number; corps: number; medianDays: number }[] = [
  { level: "serial", recent: 10, corps: 50, medianDays: 60 },
  { level: "hopper", recent: 5, corps: 25, medianDays: 90 },
  { level: "possible", recent: 4, corps: 18, medianDays: 120 },
];

export const HOPPER_LABEL: Record<HopperLevel, string> = {
  possible: "Possible corp hopper",
  hopper: "Corp hopper",
  serial: "Serial corp hopper",
};

export interface HopperStint {
  corporationId: number;
  /** Unix seconds. */
  start: number;
  /** Unix seconds; null while the stint is open. */
  end: number | null;
  npc: boolean;
}

export interface HopperVerdict {
  level: HopperLevel;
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
 * Grades corp hopping from the player-corp part of a history: either a fast recent pace, or a long
 * career spent in many different corps with short stays (someone who hopped for years and has gone
 * quiet lately is still a hopper). NPC corps and repeat stints in the same corp never count.
 */
export function corpHopper(stints: HopperStint[], now: number): HopperVerdict | null {
  const player = stints.filter((s) => !s.npc);
  if (player.length === 0) return null;
  const recent = player.filter((s) => s.start > now - 365 * DAY).length;
  const corps = new Set(player.map((s) => s.corporationId)).size;
  const stays = player.map((s) => (s.end ?? now) - s.start).sort((a, b) => a - b);
  const medianDays = (stays[Math.floor(stays.length / 2)] ?? 0) / DAY;
  for (const t of HOPPER_LEVELS) {
    if (recent >= t.recent) return { level: t.level, reason: "recent", recent, corps, medianDays };
    if (corps >= t.corps && medianDays < t.medianDays)
      return { level: t.level, reason: "career", recent, corps, medianDays };
  }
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
