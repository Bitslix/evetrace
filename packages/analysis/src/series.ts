/** Membership-over-time series reconstructed from employment intervals. */

export interface Interval {
  start: number;
  /** null = still a member */
  end: number | null;
}

export type Granularity = "day" | "week" | "month";

export interface MembershipPoint {
  /** Bucket start, unix seconds (UTC). */
  t: number;
  joined: number;
  left: number;
  /** Members at the end of the bucket. */
  active: number;
}

const DAY = 86_400;

/** Pick a bucket size that keeps the series between roughly 30 and 200 points. */
export function pickGranularity(span: number): Granularity {
  if (span <= 150 * DAY) return "day";
  if (span <= 3 * 365 * DAY) return "week";
  return "month";
}

/** Start of the bucket containing `t` (weeks start on Monday, all UTC). */
export function bucketStart(t: number, g: Granularity): number {
  const d = new Date(t * 1000);
  if (g === "month") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000;
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
  if (g === "day") return day;
  const weekday = (d.getUTCDay() + 6) % 7; // Monday = 0
  return day - weekday * DAY;
}

function nextBucket(t: number, g: Granularity): number {
  if (g === "day") return t + DAY;
  if (g === "week") return t + 7 * DAY;
  const d = new Date(t * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000;
}

/**
 * Count joins, leaves and the running member total per bucket from `from` until `now`.
 * Intervals that started before `from` count towards the initial total.
 */
export function membershipSeries(
  intervals: readonly Interval[],
  now: number,
  options: {
    from?: number;
    granularity?: Granularity;
    /**
     * Earliest start of all intervals, for a caller that passes only those still open at `from`
     * (the others add nothing to a window that starts there): keeps the window where it would be.
     */
    earliest?: number | null;
  } = {},
): { granularity: Granularity; points: MembershipPoint[] } {
  if (intervals.length === 0 && options.earliest == null) return { granularity: "month", points: [] };
  let earliest = options.earliest ?? Number.POSITIVE_INFINITY;
  for (const i of intervals) if (i.start < earliest) earliest = i.start;
  const from = Math.max(options.from ?? earliest, earliest);
  const granularity = options.granularity ?? pickGranularity(now - from);

  const joins = new Map<number, number>();
  const leaves = new Map<number, number>();
  let active = 0;
  for (const i of intervals) {
    if (i.start < from) {
      if (i.end === null || i.end >= from) active++;
    } else {
      const b = bucketStart(i.start, granularity);
      joins.set(b, (joins.get(b) ?? 0) + 1);
    }
    if (i.end !== null && i.end >= from && i.end <= now) {
      const b = bucketStart(i.end, granularity);
      leaves.set(b, (leaves.get(b) ?? 0) + 1);
    }
  }

  const points: MembershipPoint[] = [];
  for (let t = bucketStart(from, granularity); t <= now; t = nextBucket(t, granularity)) {
    const joined = joins.get(t) ?? 0;
    const left = leaves.get(t) ?? 0;
    active += joined - left;
    points.push({ t, joined, left, active });
  }
  return { granularity, points };
}
