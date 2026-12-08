const DAY = 86_400;

/** One war as seen by one corporation: live from declaration until it finishes (null = running). */
export interface WarInterval {
  warId: number;
  start: number;
  end: number | null;
}

/** A stretch of time a corporation spent at war, merged across overlapping wars. */
export interface WarPeriod {
  start: number;
  /** Unix seconds; `now` while the corp is still at war. */
  end: number;
  ongoing: boolean;
  warIds: number[];
}

/** Peace shorter than this does not count as peace (one war ends, the next was already declared). */
export const WAR_PEACE_GAP = 7 * DAY;

/** Membership of a corporation in an alliance (end null = still a member). */
export interface AllianceMembership {
  allianceId: number;
  start: number;
  end: number | null;
}

/**
 * The wars one corporation fought: its own, plus its alliance's wars while it was a member
 * (an alliance's war binds every member corp), clipped to the membership.
 */
export function corpWarIntervals(
  direct: WarInterval[],
  allianceWars: Map<number, WarInterval[]>,
  memberships: AllianceMembership[],
  now: number,
): WarInterval[] {
  const out = [...direct];
  for (const m of memberships) {
    const mEnd = m.end ?? now;
    for (const w of allianceWars.get(m.allianceId) ?? []) {
      const wEnd = w.end ?? now;
      if (w.start >= mEnd || wEnd <= m.start) continue;
      const end = Math.min(wEnd, mEnd);
      out.push({ warId: w.warId, start: Math.max(w.start, m.start), end: end >= now ? null : end });
    }
  }
  return out;
}

/** Merge wars into periods; gaps shorter than {@link WAR_PEACE_GAP} are bridged. */
export function warPeriods(wars: WarInterval[], now: number, gap = WAR_PEACE_GAP): WarPeriod[] {
  const sorted = [...wars].sort((a, b) => a.start - b.start);
  const out: WarPeriod[] = [];
  for (const w of sorted) {
    const end = w.end ?? now;
    const last = out.at(-1);
    if (last && w.start <= last.end + gap) {
      if (end > last.end) last.end = end;
      last.ongoing ||= w.end === null;
      last.warIds.push(w.warId);
    } else out.push({ start: w.start, end, ongoing: w.end === null, warIds: [w.warId] });
  }
  return out;
}

/** Distinct wars that were live at some point between `start` and `end`. */
export function warsDuring(wars: WarInterval[], start: number, end: number, now: number): number {
  const ids = new Set<number>();
  for (const w of wars) if (w.start < end && (w.end ?? now) > start) ids.add(w.warId);
  return ids.size;
}

export interface DodgeStint {
  corporationId: number;
  start: number;
  end: number | null;
  npc: boolean;
}

export interface DodgeEvent {
  corporationId: number;
  /** When the character left the corporation. */
  left: number;
  /** "war-start": left within a week of the corp going to war. "sat-out": left during a war and rejoined the same corp once it was over. */
  kind: "war-start" | "sat-out";
  warStart: number;
  warEnd: number;
  /** Rejoin date for "sat-out". */
  returned?: number;
}

export type DodgeLevel = "possible" | "dodger";

export const DODGE_LABEL: Record<DodgeLevel, string> = {
  possible: "Possible war dodger",
  dodger: "War dodger",
};

/** Left within this long after the corp went from peace to war. */
export const DODGE_WINDOW = 7 * DAY;
/** Rejoined the same corp within this long after its war ended. */
export const RETURN_WINDOW = 30 * DAY;

export interface WarDodging {
  level: DodgeLevel | null;
  events: DodgeEvent[];
  /** Player corps the character has left (the base the events are counted against). */
  leaves: number;
}

/**
 * Does a character leave corporations when they go to war? Only peace-to-war transitions count,
 * so members of corps that are permanently at war are not flagged for leaving at a random time.
 * Sitting a war out (leave during it, rejoin the same corp after it ends) is the strongest sign.
 */
export function warDodging(
  stints: DodgeStint[],
  periodsByCorp: Map<number, WarPeriod[]>,
  now: number,
): WarDodging {
  const player = stints.filter((s) => !s.npc).sort((a, b) => a.start - b.start);
  const events: DodgeEvent[] = [];
  let leaves = 0;
  for (const s of player) {
    if (s.end === null || s.end > now) continue;
    leaves++;
    const left = s.end;
    const p = periodsByCorp.get(s.corporationId)?.find((x) => x.start <= left && left <= x.end);
    if (!p) continue;
    const back = p.ongoing
      ? undefined
      : player.find(
          (o) =>
            o.corporationId === s.corporationId &&
            o.start > left &&
            o.start >= p.end - DAY &&
            o.start <= p.end + RETURN_WINDOW,
        );
    if (back)
      events.push({
        corporationId: s.corporationId,
        left,
        kind: "sat-out",
        warStart: p.start,
        warEnd: p.end,
        returned: back.start,
      });
    else if (left - p.start <= DODGE_WINDOW)
      events.push({
        corporationId: s.corporationId,
        left,
        kind: "war-start",
        warStart: p.start,
        warEnd: p.end,
      });
  }
  const satOut = events.filter((e) => e.kind === "sat-out").length;
  const atStart = events.length - satOut;
  const level: DodgeLevel | null =
    satOut >= 2 || (satOut >= 1 && atStart >= 1) || atStart >= 3
      ? "dodger"
      : satOut >= 1 || atStart >= 2
        ? "possible"
        : null;
  return { level, events, leaves };
}

/** One-line explanation for a badge tooltip. */
export function dodgeHint(d: WarDodging): string {
  const satOut = d.events.filter((e) => e.kind === "sat-out").length;
  const atStart = d.events.length - satOut;
  const parts = [];
  if (atStart)
    parts.push(
      `left ${atStart} ${atStart === 1 ? "corporation" : "corporations"} within a week of it going to war`,
    );
  if (satOut) parts.push(`sat out ${satOut} ${satOut === 1 ? "war" : "wars"} and rejoined afterwards`);
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}
