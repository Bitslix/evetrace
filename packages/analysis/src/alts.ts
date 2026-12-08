import { cosineSimilarity } from "./activity";

/**
 * Explainable alt scoring. Every signal returns points plus a human-readable reason; the total
 * (capped at 100) is an indication, never proof – public data cannot tell alts from friends with
 * identical habits.
 */

export interface SyncEvent {
  corpId: number;
  /** Both joined within the window. */
  join: boolean;
  /** Both left within the window. */
  leave: boolean;
  /** Characters (incl. both) that joined/left this corp in the same window – discounts block moves. */
  crowd: number;
  npc: boolean;
}

export interface AltFeatures {
  nameA: string;
  nameB: string;
  syncEvents: SyncEvent[];
  /** |birthday A − birthday B| in days. */
  birthdayDeltaDays: number | null;
  sameFirstCorp: boolean;
  sharedKills: number;
  /**
   * Shared kills by gang size: small gangs (≤ 5 attackers) and mid-size (6–15); the rest are fleets.
   * A corp fleet puts everyone on the same killmails, so fleets count least. Unknown → all mid-size.
   */
  sharedGangs?: { small: number; mid: number };
  /** Killmails of A (the character being checked, usually backfilled from zKillboard). */
  killmailsA: number;
  /**
   * Killmails of B, or null when B's own killmails were never fetched: then the only ones known are
   * those shared with A, and B would look 100 % tied to A.
   */
  killmailsB: number | null;
  /** 24 buckets (UTC hour), killmails. */
  hoursA: readonly number[];
  hoursB: readonly number[];
  /** One is CEO/creator of a small corp the other was a member of. */
  corpLink: { corpId: number; corpName: string | null; role: "ceo" | "creator"; members: number } | null;
}

export type SignalKey = "sync" | "creation" | "killmails" | "timezone" | "name" | "corp";

export interface Signal {
  key: SignalKey;
  label: string;
  points: number;
  max: number;
  detail: string;
}

export interface AltScore {
  score: number;
  signals: Signal[];
  /** Why the score was held down, e.g. activity signals without any identity signal. */
  note?: string;
}

/** Below this a candidate is not listed: flying in the same corp fleets reaches about that. */
export const ALT_MIN_SCORE = 25;

export type AltLevel = "very-strong" | "strong" | "moderate" | "weak";

/** Verdict levels for listed candidates (score ≥ ALT_MIN_SCORE). */
export function altLevel(score: number): AltLevel {
  if (score >= 75) return "very-strong";
  if (score >= 55) return "strong";
  if (score >= 40) return "moderate";
  return "weak";
}

/** Flying together and keeping the same hours alone never make a strong case: corp mates do both. */
export const ACTIVITY_ONLY_CAP = 20;
const IDENTITY: SignalKey[] = ["sync", "creation", "name", "corp"];

export const SIGNAL_MAX: Record<SignalKey, number> = {
  sync: 55,
  creation: 15,
  killmails: 20,
  timezone: 10,
  name: 15,
  corp: 12,
};

/** Levenshtein distance (iterative, two rows). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((prev[j] as number) + 1, (cur[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
    }
    prev = cur;
  }
  return prev[b.length] as number;
}

const ALT_WORDS = /\b(alt|alts|jr|junior|sr|ii|iii|iv|the\s*\d+|\d+)\b/g;
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** 0..1 name similarity plus the pattern that matched (e.g. "Name 2", "Name Alt"). */
export function nameSimilarity(a: string, b: string): { value: number; reason: string | null } {
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return { value: 0, reason: null };
  const ca = na.replace(ALT_WORDS, "").replace(/\s+/g, " ").trim();
  const cb = nb.replace(ALT_WORDS, "").replace(/\s+/g, " ").trim();
  if (ca.length >= 3 && ca === cb && na !== nb)
    return { value: 1, reason: `same base name “${ca}” with numbering/alt suffix` };
  const dist = levenshtein(na, nb);
  const ratio = 1 - dist / Math.max(na.length, nb.length);
  if (ratio >= 0.75 && Math.min(na.length, nb.length) >= 5)
    return { value: ratio, reason: `${Math.round(ratio * 100)}% similar` };
  const ta = na.split(" ");
  const tb = nb.split(" ");
  const shared = ta.filter((t) => t.length >= 5 && tb.includes(t));
  if (shared.length) return { value: 0.55, reason: `shared name part “${shared[0]}”` };
  return { value: ratio > 0.5 ? ratio * 0.5 : 0, reason: null };
}

const round = (n: number) => Math.round(n * 10) / 10;

export function scoreAlt(f: AltFeatures): AltScore {
  const signals: Signal[] = [];

  // 1. Synchronous corp hopping – strongest public signal, discounted for block moves and NPC corps.
  let s = 0;
  let corps = 0;
  for (const e of f.syncEvents) {
    const w = (e.npc ? 0.15 : 1) * Math.min(1, 2 / Math.max(2, e.crowd));
    const v = (e.join ? 1 : 0) + (e.leave ? 1 : 0);
    if (v === 0) continue;
    corps++;
    s += w * (e.join && e.leave ? 2.5 : v);
  }
  if (s > 0) {
    // A group that always moves together (a squad hopping corps) fits every member equally well:
    // the larger the usual crowd, the less the pairing says about these two in particular.
    const crowds = f.syncEvents
      .filter((e) => (e.join || e.leave) && !e.npc)
      .map((e) => e.crowd)
      .sort((a, b) => a - b);
    const typical = crowds.length ? (crowds[Math.floor((crowds.length - 1) / 2)] as number) : 2;
    const group = Math.min(1, 3 / Math.max(2, typical));
    const pts = SIGNAL_MAX.sync * group * (1 - Math.exp(-s / 2.2));
    const joins = f.syncEvents.filter((e) => e.join).length;
    const leaves = f.syncEvents.filter((e) => e.leave).length;
    if (pts >= 0.5)
      signals.push({
        key: "sync",
        label: "Synchronous corp moves",
        points: round(pts),
        max: SIGNAL_MAX.sync,
        detail: `Joined ${joins}× and left ${leaves}× the same corp within 48 h, across ${corps} corporation${corps === 1 ? "" : "s"}${typical > 3 ? `; usually ${typical} characters moved in the same window, so a group rather than a pair` : ""}`,
      });
  }

  // 2. Created close together.
  if (f.birthdayDeltaDays !== null && f.birthdayDeltaDays <= 14) {
    const d = f.birthdayDeltaDays;
    let pts = d <= 1 ? 10 : d <= 7 ? 6 : 3;
    if (f.sameFirstCorp) pts += 5;
    signals.push({
      key: "creation",
      label: "Created close together",
      points: Math.min(pts, SIGNAL_MAX.creation),
      max: SIGNAL_MAX.creation,
      detail: `${d < 1 ? "Same day" : `${Math.round(d)} days apart`}${f.sameFirstCorp ? ", same starter corp" : ""}`,
    });
  }

  // 3. Flying together: share of the killmails, weighted towards small gangs.
  // B's count is only trusted when B's own killmails were fetched; otherwise A's count is the base.
  const bKnown = f.killmailsB !== null && f.killmailsB > f.sharedKills;
  if (f.sharedKills > 0) {
    const small = f.sharedGangs?.small ?? 0;
    const mid = f.sharedGangs ? f.sharedGangs.mid : f.sharedKills;
    const weight = small + 0.4 * mid + 0.1 * Math.max(0, f.sharedKills - small - mid);
    const base = Math.max(1, bKnown ? Math.min(f.killmailsA, f.killmailsB as number) : f.killmailsA);
    const ratio = Math.min(1, f.sharedKills / base);
    const gang = Math.min(1, weight / f.sharedKills);
    const pts = SIGNAL_MAX.killmails * ratio * gang * (1 - Math.exp(-weight / 3));
    if (pts >= 0.5) {
      signals.push({
        key: "killmails",
        label: "Fly together",
        points: round(pts),
        max: SIGNAL_MAX.killmails,
        detail: `${f.sharedKills} shared kills${f.sharedGangs ? ` (${small} in gangs of up to 5)` : ""} = ${Math.round(ratio * 100)}% of ${bKnown ? "the less active character's" : "this character's"} killmails`,
      });
    }
  }

  // 4. Same hours of activity. The hours come from killmails, so hours that mostly stem from the
  // shared kills prove nothing new; only B's independent activity counts.
  const ta = f.hoursA.reduce((a, b) => a + b, 0);
  const tb = f.hoursB.reduce((a, b) => a + b, 0);
  const independent = bKnown ? 1 - f.sharedKills / (f.killmailsB as number) : 0;
  if (ta >= 10 && tb >= 10 && independent >= 0.5) {
    const cos = cosineSimilarity(f.hoursA, f.hoursB);
    const pts = SIGNAL_MAX.timezone * independent * Math.max(0, (cos - 0.6) / 0.4);
    if (pts >= 0.5)
      signals.push({
        key: "timezone",
        label: "Same active hours",
        points: round(pts),
        max: SIGNAL_MAX.timezone,
        detail: `Hourly activity profiles ${Math.round(cos * 100)}% similar`,
      });
  }

  // 5. Similar names.
  const n = nameSimilarity(f.nameA, f.nameB);
  if (n.reason && n.value >= 0.5) {
    signals.push({
      key: "name",
      label: "Similar names",
      points: round(SIGNAL_MAX.name * Math.min(1, (n.value - 0.4) / 0.6)),
      max: SIGNAL_MAX.name,
      detail: n.reason,
    });
  }

  // 6. Holding / one-man corps.
  if (f.corpLink) {
    const small = f.corpLink.members <= 5;
    signals.push({
      key: "corp",
      label: "Corp structure",
      points: small ? SIGNAL_MAX.corp : 5,
      max: SIGNAL_MAX.corp,
      detail: `${f.corpLink.role === "ceo" ? "CEO" : "Creator"} of ${f.corpLink.corpName ?? `#${f.corpLink.corpId}`} (currently ${f.corpLink.members} member${f.corpLink.members === 1 ? "" : "s"}), where the other was a member`,
    });
  }

  signals.sort((a, b) => b.points - a.points);
  const identity = signals.filter((x) => IDENTITY.includes(x.key)).reduce((sum, x) => sum + x.points, 0);
  const activity = signals.filter((x) => !IDENTITY.includes(x.key)).reduce((sum, x) => sum + x.points, 0);
  let note: string | undefined;
  let total = identity + activity;
  if (identity < 5 && activity > ACTIVITY_ONLY_CAP) {
    total = identity + ACTIVITY_ONLY_CAP;
    note = `Held at ${ACTIVITY_ONLY_CAP} points for activity: flying together and similar hours alone fit any corp mate.`;
  }
  const score = Math.min(100, Math.round(total));
  return note ? { score, signals, note } : { score, signals };
}
