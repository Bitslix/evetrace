import { cosineSimilarity, estimateTimezone } from "./activity";

const DAY = 86_400;
/** No killmail for this long counts as dormant. */
export const DORMANT_SECONDS = 365 * DAY;
/** Both sides of a pivot need this many killmails before their active hours are compared. */
const MIN_KILLMAILS_PER_SIDE = 10;
/**
 * …spread over this many days: one fleet night says nothing about someone's timezone, however
 * many killmails it produced.
 */
const MIN_ACTIVE_DAYS_PER_SIDE = 5;
/** Below this cosine similarity the active hours before and after count as different. */
const TIMEZONE_SHIFT_BELOW = 0.6;
/** …and the centre of activity must move at least this many hours (19:00 → 21:00 is the same player). */
const MIN_PEAK_SHIFT_HOURS = 4;
/** A new player corp joined this soon after a listing fits a new owner moving the character. */
const CORP_AFTER_LISTING = 60 * DAY;

export interface OwnershipInput {
  /** Sale threads posted by this character (Character Bazaar, kind "wts"). */
  listings: { createdAt: number; sold: boolean }[];
  /** Times of all the character's killmails (kills and losses), any order. */
  killTimes: number[];
  /** Start of every corporation stint. */
  corpJoins: { at: number; npc: boolean }[];
}

export type OwnershipVerdict = "none" | "possible" | "likely";

export interface OwnershipSignal {
  key: "bazaar" | "sold" | "dormancy" | "timezone" | "corp";
  /** strong: points at a sale by itself; supporting: only adds weight to another signal. */
  strength: "strong" | "supporting";
  label: string;
  detail: string;
  at: number | null;
}

export interface OwnershipAssessment {
  verdict: OwnershipVerdict;
  /** Best guess when the owner changed: the latest listing, else the end of the dormant spell. */
  pivot: number | null;
  signals: OwnershipSignal[];
}

/**
 * Active hours by UTC hour of day, each (day, hour) counted once: a roam with thirty kills in one
 * hour is one active hour, not thirty votes for that hour.
 */
const hours = (times: number[]) => {
  const h = new Array<number>(24).fill(0);
  for (const slot of new Set(times.map((t) => Math.floor(t / 3600)))) {
    const i = slot % 24;
    h[i] = (h[i] ?? 0) + 1;
  }
  return h;
};
const activeDays = (times: number[]) => new Set(times.map((t) => Math.floor(t / DAY))).size;
/** Hours between two times of day, the short way round the clock. */
const clockDistance = (a: number, b: number) => Math.min(Math.abs(a - b), 24 - Math.abs(a - b));
const hh = (n: number) => `${String(n).padStart(2, "0")}:00`;
const years = (s: number) => {
  const y = s / (365 * DAY);
  return y >= 2 ? `${Math.floor(y)} years` : y >= 1 ? "over a year" : `${Math.round(s / DAY)} days`;
};
const ymd = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

/**
 * Indications that a character changed hands. Nothing public proves a transfer: a forum listing
 * may never have sold, and a character can be sold without one. Every result is an indication.
 */
export function assessOwnership(input: OwnershipInput): OwnershipAssessment {
  const signals: OwnershipSignal[] = [];
  const listings = [...input.listings].sort((a, b) => a.createdAt - b.createdAt);
  const kills = [...input.killTimes].sort((a, b) => a - b);
  const latest = listings.at(-1);

  if (latest) {
    signals.push({
      key: "bazaar",
      strength: "strong",
      label: "Offered for sale",
      detail:
        listings.length === 1
          ? `The character posted a sale thread in the official forum's Character Bazaar on ${ymd(latest.createdAt)}.`
          : `The character posted ${listings.length} sale threads in the Character Bazaar, the latest on ${ymd(latest.createdAt)}.`,
      at: latest.createdAt,
    });
    const sold = listings.filter((l) => l.sold).at(-1);
    if (sold)
      signals.push({
        key: "sold",
        strength: "strong",
        label: "Thread marked sold",
        detail: `The sale thread from ${ymd(sold.createdAt)} carries "sold" in its title. Whether the transfer went through is not public.`,
        at: sold.createdAt,
      });
  }

  // Longest dormant spell that ended with activity again; with a listing, one around the listing.
  let gap: { from: number; to: number } | null = null;
  for (let i = 1; i < kills.length; i++) {
    const from = kills[i - 1] as number;
    const to = kills[i] as number;
    if (to - from < DORMANT_SECONDS) continue;
    if (latest && !(from - 30 * DAY <= latest.createdAt && latest.createdAt <= to + 30 * DAY)) continue;
    if (!gap || to - from > gap.to - gap.from) gap = { from, to };
  }
  const pivot = latest?.createdAt ?? gap?.to ?? null;
  if (gap)
    signals.push({
      key: "dormancy",
      strength: "supporting",
      label: "Dormant, then active again",
      detail: `No killmail for ${years(gap.to - gap.from)} (${ymd(gap.from)} → ${ymd(gap.to)}), then active again${
        latest ? ", around the sale thread" : ""
      }.`,
      at: gap.to,
    });

  if (pivot !== null) {
    const before = kills.filter((t) => t < pivot);
    const after = kills.filter((t) => t >= pivot);
    const [daysBefore, daysAfter] = [activeDays(before), activeDays(after)];
    if (
      before.length >= MIN_KILLMAILS_PER_SIDE &&
      after.length >= MIN_KILLMAILS_PER_SIDE &&
      daysBefore >= MIN_ACTIVE_DAYS_PER_SIDE &&
      daysAfter >= MIN_ACTIVE_DAYS_PER_SIDE
    ) {
      const [a, b] = [hours(before), hours(after)];
      const similarity = cosineSimilarity(a, b);
      const [tzA, tzB] = [estimateTimezone(a), estimateTimezone(b)];
      if (
        tzA &&
        tzB &&
        similarity < TIMEZONE_SHIFT_BELOW &&
        clockDistance(tzA.peakHourUtc, tzB.peakHourUtc) >= MIN_PEAK_SHIFT_HOURS
      )
        signals.push({
          key: "timezone",
          strength: "supporting",
          label: "Active hours changed",
          detail: `Activity centred around ${hh(tzA.peakHourUtc)} UTC (${tzA.label}) before ${ymd(pivot)} and around ${hh(
            tzB.peakHourUtc,
          )} UTC (${tzB.label}) after (${Math.round(similarity * 100)}% alike, ${daysBefore} vs ${daysAfter} active days).`,
          at: pivot,
        });
    }
  }

  if (latest) {
    const join = input.corpJoins
      .filter((j) => !j.npc && j.at >= latest.createdAt && j.at - latest.createdAt <= CORP_AFTER_LISTING)
      .sort((a, b) => a.at - b.at)[0];
    if (join)
      signals.push({
        key: "corp",
        strength: "supporting",
        label: "New corporation after the listing",
        detail: `Joined a player corporation ${Math.max(0, Math.round((join.at - latest.createdAt) / DAY))} days after the sale thread.`,
        at: join.at,
      });
  }

  const supporting = signals.filter((s) => s.strength === "supporting").length;
  const has = (k: OwnershipSignal["key"]) => signals.some((s) => s.key === k);
  const verdict: OwnershipVerdict = latest
    ? has("sold") || supporting > 0
      ? "likely"
      : "possible"
    : has("dormancy") && has("timezone")
      ? "possible"
      : "none";
  return { verdict, pivot: verdict === "none" ? null : pivot, signals: verdict === "none" ? [] : signals };
}
