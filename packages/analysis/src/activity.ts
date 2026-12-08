/** 24-bucket UTC hour histogram helpers (activity profiles, timezone estimation). */

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  if (na === 0 || nb === 0) return 0;
  return dot / Math.sqrt(na * nb);
}

export type TimezoneLabel = "EUTZ" | "USTZ" | "AUTZ";

/** Rough EVE timezone buckets by peak UTC hour (community convention). */
const TZ_CENTERS: Record<TimezoneLabel, number> = { EUTZ: 19, USTZ: 2, AUTZ: 11 };

/**
 * Estimate the primary timezone from a 24-bucket UTC hour histogram.
 * Uses a circular weighted mean so activity around midnight UTC is handled correctly.
 */
export function estimateTimezone(
  hours: readonly number[],
): { label: TimezoneLabel; peakHourUtc: number; confidence: number } | null {
  const total = hours.reduce((s, v) => s + v, 0);
  if (total === 0) return null;
  let sx = 0;
  let sy = 0;
  hours.forEach((v, h) => {
    const angle = (h / 24) * 2 * Math.PI;
    sx += v * Math.cos(angle);
    sy += v * Math.sin(angle);
  });
  const angle = Math.atan2(sy, sx);
  const peak = ((angle / (2 * Math.PI)) * 24 + 24) % 24;
  const concentration = Math.sqrt(sx * sx + sy * sy) / total; // 0 = spread evenly, 1 = single hour

  let best: TimezoneLabel = "EUTZ";
  let bestDist = Infinity;
  for (const [label, center] of Object.entries(TZ_CENTERS) as [TimezoneLabel, number][]) {
    const d = Math.min(Math.abs(peak - center), 24 - Math.abs(peak - center));
    if (d < bestDist) {
      bestDist = d;
      best = label;
    }
  }
  return { label: best, peakHourUtc: Math.round(peak) % 24, confidence: Number(concentration.toFixed(2)) };
}
