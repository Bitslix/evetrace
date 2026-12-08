import { cosineSimilarity } from "./activity";

const DAY = 86_400;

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
  /** Joined within minutes of each other (false: only within the 48 h window; unset: unknown). */
  joinTight?: boolean;
  /** Left within minutes of each other. Leaving is the player's own click, so it says more. */
  leaveTight?: boolean;
  /** Both passed through in under three days: a service or transit corp, not a home. */
  brief?: boolean;
  /** When the main joined / left (unix seconds): a leave and the next join at once are one switch. */
  joinAt?: number;
  leaveAt?: number;
}

/** A stint in a corporation, for {@link careerOverlap}. */
export interface CareerStint {
  corporationId: number;
  start: number;
  end: number | null;
}

/** Time both were in player corps, and the part of it they spent in the same corp (days). */
export interface Career {
  bothDays: number;
  togetherDays: number;
}

/** A player corporation both characters were members of at the same time. */
export interface SharedCorp {
  corpId: number;
  corpName: string | null;
  /** Current member count from ESI. */
  members: number;
  /** Days both were members at once. */
  overlapDays: number;
  /** One of the two is the corp's CEO or its creator. */
  role: "ceo" | "creator" | null;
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
  /** Small player corps (≤ 25 members) they were in together. */
  sharedCorps?: SharedCorp[];
  /**
   * Occasions (system, half hour) on which both appear on different small-gang killmails in the same
   * system, on the same side: a scout, a cyno or a second ship of the same player shows up like that.
   */
  nearby?: number;
  /** How much of the time both were in player corps they spent in the same one. */
  career?: Career;
}

export type SignalKey = "sync" | "creation" | "killmails" | "timezone" | "name" | "corp" | "nearby" | "apart";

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

/**
 * Below this a candidate is not listed. Friends who joined a corp together once, or fly in the same
 * fleets, stay under it; a weak indication is not worth showing.
 */
export const ALT_MIN_SCORE = 40;

export type AltLevel = "very-strong" | "strong" | "moderate";

/** Verdict levels for listed candidates (score ≥ ALT_MIN_SCORE). */
export function altLevel(score: number): AltLevel {
  if (score >= 75) return "very-strong";
  if (score >= 55) return "strong";
  return "moderate";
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
  corp: 45,
  nearby: 10,
  /** Counts against: magnitude of the deduction. */
  apart: 20,
};

const NPC_MAX = 1_999_999;

/**
 * Days both characters were in player corps at the same time, and days of that in the same corp.
 * Alts follow their main most of the way; friends meet for a while and go separate ways.
 */
export function careerOverlap(a: CareerStint[], b: CareerStint[], now: number): Career {
  const player = (xs: CareerStint[]) =>
    xs.filter((x) => x.corporationId > NPC_MAX).map((x) => ({ ...x, end: x.end ?? now }));
  const pa = player(a);
  const pb = player(b);
  let both = 0;
  let together = 0;
  for (const x of pa)
    for (const y of pb) {
      const o = Math.min(x.end, y.end) - Math.max(x.start, y.start);
      if (o <= 0) continue;
      both += o;
      if (x.corporationId === y.corporationId) together += o;
    }
  return { bothDays: both / 86_400, togetherDays: together / 86_400 };
}

/** Points for a shared corp by its size: in a corp of one to five, most members are one player. */
function corpSizePoints(members: number): number {
  if (members <= 2) return 40;
  if (members <= 5) return 32;
  if (members <= 10) return 18;
  if (members <= 25) return 6;
  return 0;
}

const fmtSpan = (days: number) =>
  days >= 730
    ? `${Math.round(days / 365)} years`
    : days >= 60
      ? `${Math.round(days / 30)} months`
      : `${Math.max(1, Math.round(days))} days`;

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
  // One shared move is what friends do; repetition is what counts. Moves within minutes weigh more
  // than within two days, leaving (one's own click) more than joining (accepted by a director), and
  // passing through a service corp for a day hardly at all.
  // Leaving one corp and joining the next at the same moment is one switch, not two: moves within a
  // day of each other count once, at the weight of the strongest.
  let corps = 0;
  let tight = 0;
  const moves: { t: number | undefined; v: number }[] = [];
  for (const e of f.syncEvents) {
    const w = (e.npc ? 0.15 : 1) * Math.min(1, 2 / Math.max(2, e.crowd)) * (e.brief ? 0.2 : 1);
    const j = e.join ? (e.joinTight === false ? 0.5 : 1) : 0;
    const l = e.leave ? (e.leaveTight === false ? 0.6 : 1.5) : 0;
    if (j + l === 0) continue;
    corps++;
    if (e.joinTight || e.leaveTight) tight++;
    const both = e.join && e.leave ? 1.2 : 1;
    if (j) moves.push({ t: e.joinAt, v: w * j * both });
    if (l) moves.push({ t: e.leaveAt, v: w * l * both });
  }
  const timed = moves.filter((m) => m.t !== undefined).sort((a, b) => (a.t as number) - (b.t as number));
  let s = moves.filter((m) => m.t === undefined).reduce((sum, m) => sum + m.v, 0);
  for (let i = 0; i < timed.length; ) {
    let k = i;
    let v = 0;
    while (k < timed.length && (timed[k]?.t as number) - (timed[i]?.t as number) <= DAY) {
      v = Math.max(v, timed[k]?.v ?? 0);
      k++;
    }
    s += v;
    i = k;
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
    const pts = SIGNAL_MAX.sync * group * ((s * s) / (s * s + 6));
    const joins = f.syncEvents.filter((e) => e.join).length;
    const leaves = f.syncEvents.filter((e) => e.leave).length;
    if (pts >= 0.5)
      signals.push({
        key: "sync",
        label: "Synchronous corp moves",
        points: round(pts),
        max: SIGNAL_MAX.sync,
        detail: `Joined ${joins}× and left ${leaves}× the same corp within 48 h, across ${corps} corporation${corps === 1 ? "" : "s"}${tight ? ` (${tight}× within minutes)` : ""}${typical > 3 ? `; usually ${typical} characters moved in the same window, so a group rather than a pair` : ""}`,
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

  // 6. Small corps together. A corp of one to five is nearly always one player's (holding, alt or
  // tax corp), so time spent in it together says a lot, more so when one of the two runs it. Big
  // corps say nothing here. The best corp counts fully, further ones a quarter.
  const corps6 = (f.sharedCorps ?? [])
    .map((c) => {
      const size = corpSizePoints(c.members);
      if (size === 0 || c.overlapDays < 1) return null;
      const duration = 0.3 + 0.7 * Math.sqrt(Math.min(1, c.overlapDays / 365));
      const role = c.role && c.members <= 10 ? 8 : 0;
      return { c, pts: (size + role) * duration };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.pts - a.pts);
  if (corps6.length) {
    const [best, ...rest] = corps6 as [(typeof corps6)[number], ...typeof corps6];
    const pts = Math.min(SIGNAL_MAX.corp, best.pts + 0.25 * rest.reduce((sum, x) => sum + x.pts, 0));
    const c = best.c;
    if (pts >= 0.5)
      signals.push({
        key: "corp",
        label: "Small corp together",
        points: round(pts),
        max: SIGNAL_MAX.corp,
        detail: `Together in ${c.corpName ?? `#${c.corpId}`} (${c.members} member${c.members === 1 ? "" : "s"}) for ${fmtSpan(c.overlapDays)}${c.role ? `; one of the two is its ${c.role === "ceo" ? "CEO" : "creator"}` : ""}${rest.length ? `; ${rest.length} more small corp${rest.length === 1 ? "" : "s"} shared` : ""}`,
      });
  }

  // 7. Seen in the same place on separate killmails.
  if (f.nearby && f.nearby > 0) {
    const pts = SIGNAL_MAX.nearby * (1 - Math.exp(-f.nearby / 4));
    if (pts >= 0.5)
      signals.push({
        key: "nearby",
        label: "Same place, same time",
        points: round(pts),
        max: SIGNAL_MAX.nearby,
        detail: `${f.nearby}× on separate small-gang killmails in the same system within half an hour, on the same side`,
      });
  }

  // 8. Separate careers count against: in the same corp only a small part of the time both were in
  // player corps. Only matters when something else points at an alt.
  if (f.career && f.career.bothDays >= 365 && signals.length) {
    const share = f.career.togetherDays / f.career.bothDays;
    if (share < 0.4) {
      const pts = -SIGNAL_MAX.apart * (1 - share / 0.4);
      if (pts <= -0.5)
        signals.push({
          key: "apart",
          label: "Separate careers",
          points: round(pts),
          max: SIGNAL_MAX.apart,
          detail: `In the same corp only ${Math.round(share * 100)}% of the ${fmtSpan(f.career.bothDays)} both were in player corps`,
        });
    }
  }

  signals.sort((a, b) => b.points - a.points);
  const identity = signals.filter((x) => IDENTITY.includes(x.key)).reduce((sum, x) => sum + x.points, 0);
  const activity = signals
    .filter((x) => !IDENTITY.includes(x.key) && x.points > 0)
    .reduce((sum, x) => sum + x.points, 0);
  const against = signals.filter((x) => x.points < 0).reduce((sum, x) => sum + x.points, 0);
  let note: string | undefined;
  let total = identity + activity;
  if (identity < 5 && activity > ACTIVITY_ONLY_CAP) {
    total = identity + ACTIVITY_ONLY_CAP;
    note = `Held at ${ACTIVITY_ONLY_CAP} points for activity: flying together and similar hours alone fit any corp mate.`;
  }
  const score = Math.max(0, Math.min(100, Math.round(total + against)));
  return note ? { score, signals, note } : { score, signals };
}
