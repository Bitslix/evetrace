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
  /**
   * Players (incl. both) that joined/left this corp in the same window – discounts block moves. A
   * numbered set of characters rolled together, or a fleet, counts once; see {@link crowdPlayers}.
   */
  crowd: number;
  /** The crowd of the join alone, and of the leave alone (unset: {@link crowd}). */
  joinCrowd?: number;
  leaveCrowd?: number;
  /** Characters of the crowd that were folded into one player each because they are one set or fleet. */
  batched?: number;
  npc: boolean;
  /** Joined within minutes of each other (false: only within the 48 h window; unset: unknown). */
  joinTight?: boolean;
  /** Left within minutes of each other. Leaving is the player's own click, so it says more. */
  leaveTight?: boolean;
  /** Both passed through in under three days: a service or transit corp, not a home. */
  brief?: boolean;
  /** When the first of the two joined / left (unix seconds): a leave and the next join at once are one switch. */
  joinAt?: number;
  leaveAt?: number;
}

/** A stint in a corporation, for {@link careerOverlap}. */
export interface CareerStint {
  corporationId: number;
  start: number;
  end: number | null;
  /**
   * A corp of at most {@link HOLDING_CORP_MAX} members this character runs: where a player parks a
   * character, not a career of its own. Time there next to the other one elsewhere is no time apart,
   * once the other was a member of it too.
   */
  holding?: boolean;
}

/** A corp this small that one runs is a holding corp; see {@link CareerStint.holding}. */
export const HOLDING_CORP_MAX = 5;

/** Time both were in player corps, and the part of it they spent in the same corp (days). */
export interface Career {
  bothDays: number;
  togetherDays: number;
  /** Different player corps both were members of at once, for at least {@link PATH_MIN_DAYS}. */
  sharedCorps?: number;
}

/** A player corporation both characters were members of at the same time. */
export interface SharedCorp {
  corpId: number;
  corpName: string | null;
  /** Current member count from ESI. */
  members: number;
  /**
   * Players on record as members at a time while both were, on average over that time. A numbered
   * set of characters rolled the same day counts as one player (see {@link crowdPlayers}).
   */
  peers?: number;
  /** Different players on record as members at some point while both were. */
  passed?: number;
  /** Days both were members at once. */
  overlapDays: number;
  /** One of the two is the corp's CEO or its creator. */
  role: "ceo" | "creator" | null;
  /**
   * The other one joined within minutes of characters of its own set (created together, numbered
   * or near-identical names), this many in all, into the corp the first one runs. Unset when none.
   */
  set?: number;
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
  /** Killmails of A on record. */
  killmailsA: number;
  /**
   * A's own killmails were fetched from zKillboard, so `killmailsA` is complete. Unset counts as
   * fetched (the character being checked usually is). Unfetched counts are only a lower bound.
   */
  killmailsAKnown?: boolean;
  /**
   * Killmails of B, or null when B's own killmails were never fetched: then the only ones known are
   * those shared with A, and B would look 100 % tied to A.
   */
  killmailsB: number | null;
  /** Killmails of B on record even when B's own were never fetched (co-flown ones only). */
  killmailsBOnRecord?: number;
  /** 24 buckets (UTC hour), killmails. */
  hoursA: readonly number[];
  hoursB: readonly number[];
  /**
   * Small player corps (≤ 25 members) they were in together, and corps of up to
   * {@link FOUNDER_CORP_MAX} that one of the two runs.
   */
  sharedCorps?: SharedCorp[];
  /**
   * Occasions (system, half hour) on which both appear on different small-gang killmails in the same
   * system, on the same side: a scout, a cyno or a second ship of the same player shows up like that.
   */
  nearby?: number;
  /** How much of the time both were in player corps they spent in the same one. */
  career?: Career;
  /**
   * Character ids. Since 2016 ids are handed out in order (about two a minute), so they date a
   * character whose birthday ESI no longer returns (biomassed).
   */
  idA?: number;
  idB?: number;
  /** Both are in the same player corporation right now. */
  sameCorp?: boolean;
  /** Name parts many characters carry; see {@link nameSimilarity}. */
  commonNameParts?: ReadonlySet<string>;
}

export type SignalKey =
  | "sync"
  | "creation"
  | "killmails"
  | "timezone"
  | "name"
  | "batch"
  | "corp"
  | "nearby"
  | "path"
  | "apart";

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
 * From here a candidate is a moderate indication. Friends who joined a corp together once, or fly in
 * the same fleets, stay under it.
 */
export const ALT_MIN_SCORE = 40;

/**
 * From here, and with at least two independent kinds of evidence ({@link evidenceKinds}), a
 * candidate is listed as a weak indication. Below it nothing is claimed or shown.
 */
export const ALT_WEAK_SCORE = 30;

export type AltLevel = "very-strong" | "strong" | "moderate" | "weak" | "none";

/** Verdict level of a score. "weak" also needs corroboration to be listed; see {@link altListed}. */
export function altLevel(score: number): AltLevel {
  if (score >= 75) return "very-strong";
  if (score >= 55) return "strong";
  if (score >= ALT_MIN_SCORE) return "moderate";
  if (score >= ALT_WEAK_SCORE) return "weak";
  return "none";
}

/**
 * Kinds of evidence that do not follow from one another: corp moves, creation, corp membership,
 * the name (with the batch it backs) and activity (flying together, the same place and hours, which
 * all stem from the same killmails). Each counts once it carries 5 points.
 */
const EVIDENCE_KIND: Record<SignalKey, string | null> = {
  sync: "moves",
  creation: "creation",
  corp: "corp",
  name: "name",
  batch: "name",
  killmails: "activity",
  nearby: "activity",
  timezone: "activity",
  // The shared path and the moves along it are one record: the corp histories.
  path: "moves",
  apart: null,
};

/**
 * Independent kinds of evidence that carry weight: at least a third of their full strength and 5
 * points. Created a day apart, say, is too common to back anything up: thousands of characters are
 * created every day. Flying together is no kind of its own next to
 * a shared corp or corp moves: corp mates fly together as a matter of course, so it follows from
 * the corp history rather than adding to it. Next to a name or a creation date it does add.
 */
export function evidenceKinds(signals: readonly Signal[]): number {
  const kinds = new Set(
    signals
      .filter((s) => s.points >= Math.max(5, s.max / 3) && EVIDENCE_KIND[s.key])
      .map((s) => EVIDENCE_KIND[s.key]),
  );
  if (kinds.has("corp") || kinds.has("moves")) kinds.delete("activity");
  return kinds.size;
}

/**
 * Whether a candidate is shown: a moderate score or better, or a weak one that rests on two
 * independent kinds of evidence. One signal alone, however strong it looks, is never enough for
 * the weak band: a name farm, a shared fleet or one corp in common each have innocent explanations.
 */
export function altListed(s: Pick<AltScore, "score" | "signals">): boolean {
  if (s.score >= ALT_MIN_SCORE) return true;
  return s.score >= ALT_WEAK_SCORE && evidenceKinds(s.signals) >= 2;
}

/** Flying together and keeping the same hours alone never make a strong case: corp mates do both. */
export const ACTIVITY_ONLY_CAP = 20;
const IDENTITY: SignalKey[] = ["sync", "creation", "name", "batch", "corp", "path"];

export const SIGNAL_MAX: Record<SignalKey, number> = {
  sync: 55,
  creation: 20,
  killmails: 20,
  timezone: 10,
  name: 30,
  batch: 25,
  corp: 45,
  nearby: 10,
  path: 15,
  /** Counts against: magnitude of the deduction. */
  apart: 20,
};

const NPC_MAX = 1_999_999;

/**
 * Days both characters were in player corps at the same time, and days of that in the same corp.
 * Alts follow their main most of the way; friends meet for a while and go separate ways. A
 * character parked in its own holding corp while the other flies elsewhere is not counted apart
 * where the other was a member of that corp too: that is how one player keeps a CEO in the corp
 * their characters pass through. A holding corp the other never joined still counts: a friend who
 * stopped playing parks in one just the same.
 */
export function careerOverlap(a: CareerStint[], b: CareerStint[], now: number): Career {
  const player = (xs: CareerStint[]) =>
    xs.filter((x) => x.corporationId > NPC_MAX).map((x) => ({ ...x, end: x.end ?? now }));
  const pa = player(a);
  const pb = player(b);
  const inA = new Set(pa.map((x) => x.corporationId));
  const inB = new Set(pb.map((y) => y.corporationId));
  /** A holding corp of one that the other was a member of too. */
  const parked = (x: CareerStint, other: Set<number>) => Boolean(x.holding) && other.has(x.corporationId);
  let both = 0;
  let together = 0;
  const shared = new Map<number, number>();
  for (const x of pa)
    for (const y of pb) {
      const o = Math.min(x.end, y.end) - Math.max(x.start, y.start);
      if (o <= 0) continue;
      if (x.corporationId !== y.corporationId && (parked(x, inB) || parked(y, inA))) continue;
      both += o;
      if (x.corporationId === y.corporationId) {
        together += o;
        shared.set(x.corporationId, (shared.get(x.corporationId) ?? 0) + o);
      }
    }
  const path = [...shared.values()].filter((o) => o >= PATH_MIN_DAYS * 86_400).length;
  return { bothDays: both / 86_400, togetherDays: together / 86_400, sharedCorps: path };
}

/** A corp counts on the shared path once both were members at once for this many days. */
export const PATH_MIN_DAYS = 7;
/** From this many different corps shared along the way, the path itself is evidence. */
export const PATH_MIN_CORPS = 4;

/** From this many different players passing through while both were there, a corp was public. */
export const PUBLIC_CORP_PASSED = 25;

/**
 * The size that counts for a shared corp: the larger of today's member count and its size back
 * then, while both were there. A PvP corp of thirty that is down to five today was no private corp
 * when the two met. The size back then is counted in players, so one player's own corp holding a
 * set of their alts stays small; and many different players passing through mark a public corp
 * even if few were there at once. Corp histories on record can be incomplete, so the size back then
 * is a lower bound, never a reason to call a corp smaller than it is today.
 */
export function corpSizeThen(c: Pick<SharedCorp, "members" | "peers" | "passed">): number {
  const passed = c.passed ?? 0;
  return Math.max(c.members, Math.round(c.peers ?? 0), passed >= PUBLIC_CORP_PASSED ? passed : 0);
}

/**
 * Corps up to this size count for {@link SharedCorp.set}: one player's fleet in the corp they run.
 * Above it a corp is a real organisation whose CEO many players' sets join.
 */
export const FOUNDER_CORP_MAX = 100;
/** A set this large joining at once is one player's characters, not a group of friends. */
export const FOUNDER_SET_MIN = 3;
/** Points for a set that joined the corp the other one runs: corp evidence of its own, no more. */
const FOUNDER_SET_POINTS = 18;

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

/**
 * Words players tack onto a main's name for a second character ("Bob Alt", "Bob Cyno"). Roman
 * numerals are numbering and handled with the numbers.
 */
const ALT_WORDS = new Set([
  "alt",
  "alts",
  "jr",
  "junior",
  "sr",
  "two",
  "too",
  "cyno",
  "scout",
  "hauler",
  "haul",
  "miner",
  "mining",
  "indy",
  "industry",
  "trader",
  "trade",
  "bank",
  "market",
  "ratter",
  "prober",
  "booster",
  "links",
  "spy",
  // A streamer's characters: "MrUnluckie" / "MrUnluckie Twitch", "Bob YT".
  "twitch",
  "ttv",
  "youtube",
  "yt",
  "stream",
  "streams",
  "streamer",
  "streaming",
]);
const ROMAN: Record<string, number> = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };

/**
 * Names the game or the database gave, not the player: DUST 514 mercenaries, placeholder citizens
 * and "Character 90000001" style stubs. Thousands share a pattern, so they never say anything.
 */
const PLACEHOLDER =
  /^(?:(?:amarr|caldari|gallente|minmatar|jove)\s+(?:dust\s*)?citizen|dust\s*citizen|character)\s+\d+$/i;

/** A generated stub name ("Caldari Citizen 90013676"): never compared. */
export const isPlaceholderName = (name: string) => PLACEHOLDER.test(name.trim());

/** Lower case, accents and punctuation dropped, split into name parts ("Py Te" → ["py", "te"]). */
export function nameParts(name: string): string[] {
  return name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** The name without its last number: "Mack N Cheese3" → stem "macknchees#", number 3. */
function numbering(parts: string[]): { stem: string; num: number | null; width: number } {
  const p = [...parts];
  const last = p[p.length - 1];
  if (p.length > 1 && last && ROMAN[last]) p[p.length - 1] = String(ROMAN[last]);
  const compact = p.join("");
  const m = compact.match(/^(.*?)(\d+)(\D*)$/);
  if (!m) return { stem: compact, num: null, width: 0 };
  return { stem: `${m[1]}#${m[3]}`, num: Number(m[2]), width: (m[2] as string).length };
}

export type NameMatch =
  | "lookalike"
  | "initial"
  | "spelling"
  | "series"
  | "suffix"
  | "swapped"
  | "typo"
  | "short"
  | "single"
  | "part"
  | "scheme"
  | "code"
  | "word";

/**
 * Capital I and small l look the same in the game's font, so "SixShooter IllIlIllIl" and
 * "SixShooter llllIlIIlI" read as one name: a player rolls a set of characters that way because a
 * name cannot be taken twice. Lower case with every I/l as one letter.
 */
const glyphs = (name: string) => name.normalize("NFKC").trim().replace(/I/g, "l").toLowerCase();

/** A name part this long, without its first letter, is too long to rhyme by chance. */
export const INITIAL_REST_MIN = 7;

/**
 * The same name parts except one, which differs only in its first letter and is long enough
 * ({@link INITIAL_REST_MIN} letters after it) not to be a chance rhyme. Returns that part's index.
 */
export function initialSwap(pa: readonly string[], pb: readonly string[]): number | null {
  if (pa.length !== pb.length) return null;
  let at: number | null = null;
  for (let i = 0; i < pa.length; i++) {
    const x = pa[i] as string;
    const y = pb[i] as string;
    if (x === y) continue;
    if (at !== null) return null;
    if (x.length !== y.length || x.length - 1 < INITIAL_REST_MIN || /\d/.test(x) || /\d/.test(y)) return null;
    if (x[0] === y[0] || x.slice(1) !== y.slice(1)) return null;
    at = i;
  }
  return at;
}

/** A code part of a naming scheme: short, with a digit ("x1h", "b7"). */
const CODE_PART = /^(?=.*\d)[\p{L}\p{N}]{2,4}$/u;
/** The numbered last part of a naming scheme: a short letter prefix and at least three digits. */
const SCHEME_NUMBER = /^(\p{L}{0,3})(\d{3,})$/u;

/**
 * Two names built from one template: the same leading word, the same short codes or codes one
 * character apart, and a numbered last part with as many digits ("Havok-X1H-L001" /
 * "Havok-X1B-PS021"). A player running a fleet of characters names each set after one scheme and
 * numbers within it. Not two names of one series (that is the numbered series) and not plain words
 * between the leading word and the number: those are a player's own name, not a template.
 */
export function sameScheme(pa: readonly string[], pb: readonly string[]): boolean {
  if (pa.length !== pb.length || pa.length < 3) return false;
  const first = pa[0] as string;
  if (first !== pb[0] || first.length < 3) return false;
  const la = (pa[pa.length - 1] as string).match(SCHEME_NUMBER);
  const lb = (pb[pb.length - 1] as string).match(SCHEME_NUMBER);
  if (!la || !lb || (la[2] as string).length !== (lb[2] as string).length) return false;
  for (let i = 1; i < pa.length - 1; i++) {
    const x = pa[i] as string;
    const y = pb[i] as string;
    if (!CODE_PART.test(x) || !CODE_PART.test(y)) return false;
    if (x !== y && (x.length !== y.length || levenshtein(x, y) !== 1)) return false;
  }
  return true;
}

/** A coded name's stem needs this many letters: shorter ones collide by chance. */
const CODE_STEM_MIN = 5;

/**
 * Words players number a set with instead of digits: Greek letters, number words and ordinals.
 * "two" is left to the alt words ("Bob" / "Bob Two").
 */
const SERIES_WORDS = [
  "alpha",
  "beta",
  "gamma",
  "delta",
  "epsilon",
  "zeta",
  "eta",
  "theta",
  "iota",
  "kappa",
  "lambda",
  "omicron",
  "sigma",
  "upsilon",
  "omega",
  "one",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "first",
  "second",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
];
/** The shortest stem before a series word: "Pro Min" + "Gamma"; shorter ones collide by chance. */
const SERIES_STEM_MIN = 4;

/**
 * The series word a name part stands for: the word itself, a slip of one letter in a long one
 * ("Delte"), or a cut of three letters or more ("Sec", "Eps"). Null for any other part.
 */
function seriesWord(part: string): string | null {
  if (part.length < 3) return null;
  for (const w of SERIES_WORDS) if (w === part) return w;
  for (const w of SERIES_WORDS) if (w.length >= 5 && part.length >= 5 && levenshtein(w, part) === 1) return w;
  for (const w of SERIES_WORDS) if (w.length > part.length && w.startsWith(part)) return w;
  return null;
}

/**
 * A name ending in a series word, also glued on in camel case ("Pro MinGamma", "Pro Min Gamma"):
 * the stem before it and the word it stands for. Null for any other name.
 */
export function seriesName(name: string): { stem: string; word: string } | null {
  const parts = nameParts(name.normalize("NFKC").replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2"));
  if (parts.length < 2) return null;
  const word = seriesWord(parts[parts.length - 1] as string);
  const stem = parts.slice(0, -1).join("");
  return word && stem.length >= SERIES_STEM_MIN && !/\d/.test(stem) ? { stem, word } : null;
}

/**
 * A name ending in a short code in capitals or digits after a lower-case stem ("DarkerDY",
 * "Darker XD", "Miner-B7"): a player rolling a set keeps the stem and varies the code. Null for any
 * other name, and for names in capitals throughout, where no stem can be told from its code.
 */
export function codedName(name: string): { stem: string; code: string } | null {
  const m = name
    .normalize("NFKC")
    .trim()
    .match(/^(.*\p{Ll})[\s._-]?([\p{Lu}\d]{2,3})$/u);
  if (!m) return null;
  const stem = nameParts(m[1] as string).join("");
  return stem.length >= CODE_STEM_MIN ? { stem, code: m[2] as string } : null;
}

export interface NameSimilarity {
  /** 0..1, how much the two names point at one player. */
  value: number;
  kind: NameMatch | null;
  reason: string | null;
}

/**
 * How much two character names look like one player's: the same name written differently, a
 * numbered series ("Miner 01" / "Miner 02", "689002" / "689006"), an alt suffix ("Bob" / "Bob Alt"),
 * a single name inside a full one ("Quorks" / "Quorks Tadaruwa"), swapped parts or a typo.
 * Short names one letter apart ("Py Te" / "Py Ta") are a weak hint: often one player's letter
 * series, as often two players.
 * `common` holds name parts many characters carry ("alexander", "skywalker"): sharing one of those
 * says nothing.
 */
export function nameSimilarity(a: string, b: string, common?: ReadonlySet<string>): NameSimilarity {
  const none: NameSimilarity = { value: 0, kind: null, reason: null };
  if (isPlaceholderName(a) || isPlaceholderName(b)) return none;
  const pa = nameParts(a);
  const pb = nameParts(b);
  const ca = pa.join("");
  const cb = pb.join("");
  if (!ca || !cb || a.trim().toLowerCase() === b.trim().toLowerCase()) return none;
  const found: NameSimilarity[] = [];
  const add = (value: number, kind: NameMatch, reason: string) => found.push({ value, kind, reason });

  // The same name in look-alike letters: only I and l swapped, nothing else.
  if (glyphs(a) === glyphs(b) && ca.length >= 3)
    add(0.9, "lookalike", `the same name in look-alike letters I / l (“${a}” / “${b}”)`);

  // Another first letter, the rest identical: "Calteriana" / "Galteriana" / "Halteriana". A player
  // rolling a set varies the initial so the name stays readable as one. Only long parts: short
  // words rhyme by chance ("Mason" / "Jason", "Fighter" / "Lighter").
  // Not where the part is a common name many players carry ("Catherine" / "Katherine").
  const swapped = initialSwap(pa, pb);
  if (swapped !== null && !common?.has(pa[swapped] as string) && !common?.has(pb[swapped] as string))
    add(0.9, "initial", `the same name with another first letter (“${a}” / “${b}”)`);

  // Same letters, different spacing, case or punctuation: "Py Te" / "PyTe" / "py-te".
  if (ca === cb && ca.length >= 3)
    add(0.6, "spelling", `the same name written differently (“${a}” / “${b}”)`);

  // Numbered series. Pure numbers need three digits; a common word with random numbers
  // ("shadow561" / "shadow442") is a weak hint only.
  const na = numbering(pa);
  const nb = numbering(pb);
  // "Bob" / "Bob 2": the unnumbered name is the stem with the number at the end.
  const numbered =
    na.num !== null && nb.num !== null
      ? na.stem === nb.stem
      : na.num !== null
        ? na.stem === `${nb.stem}#`
        : nb.num !== null && nb.stem === `${na.stem}#`;
  if (numbered) {
    const base = na.stem.replace("#", "");
    if (na.num === null || nb.num === null) {
      if (base.length >= 3) add(0.9, "series", `the same name plus a number (“${a}” / “${b}”)`);
    } else {
      const delta = Math.abs(na.num - nb.num);
      const wide = Math.max(na.width, nb.width);
      if (base.length >= 3 || wide >= 3) {
        // Up to 20 apart: players number their alts 01–20 and more, and a gap of a few is common.
        if (delta === 0) add(1, "series", `the same number written differently (“${a}” / “${b}”)`);
        else if (delta <= 20) add(1, "series", `numbered series (“${a}” / “${b}”), numbers ${delta} apart`);
        else if (delta <= 100)
          add(0.75, "series", `numbered series (“${a}” / “${b}”), numbers ${delta} apart`);
        // Further apart is a common word with random numbers ("Raven 463" / "Raven74").
      } else if (delta > 0 && delta <= 20 && base.length + wide >= 3) {
        // Too short for a series on its own ("AB1" / "AB2"): a hint once the corp history agrees.
        add(0.5, "short", `short names one number apart (“${a}” / “${b}”)`);
      }
    }
  }

  // One naming scheme with another code or series letter: a weak hint for the corp history to back.
  if (!numbered && sameScheme(pa, pb)) add(0.5, "scheme", `the same naming scheme (“${a}” / “${b}”)`);

  // The same stem with another short code: "DarkerDY" / "DarkerXD" / "DarkerLZ". Plenty of players
  // write a word and two capitals, so it is a hint for the corp history to back. Two numbers are
  // left to the numbered series, which knows how far apart they are.
  const codeA = codedName(a);
  const codeB = codedName(b);
  if (
    !numbered &&
    codeA &&
    codeB &&
    codeA.stem === codeB.stem &&
    codeA.code.length === codeB.code.length &&
    codeA.code.toLowerCase() !== codeB.code.toLowerCase() &&
    !(/^\d+$/.test(codeA.code) && /^\d+$/.test(codeB.code))
  )
    add(0.5, "code", `the same name with another code (“${a}” / “${b}”)`);

  // The same stem numbered with words: "Pro MinOne" / "Pro MinSec" / "Pro MinGamma". A set named
  // that way mixes Greek letters and number words; a hint for the corp history to back, since
  // "Dark Alpha" and "Dark Omega" can be two players.
  const wordA = seriesName(a);
  const wordB = seriesName(b);
  if (wordA && wordB && wordA.stem === wordB.stem && wordA.word !== wordB.word)
    add(0.5, "word", `the same name with another series word (“${a}” / “${b}”)`);

  // Alt suffix: the same name with "Alt", "Cyno", "Jr" … or a number word added.
  const core = (p: string[]) => p.filter((t) => !ALT_WORDS.has(t) && !/^\d+$/.test(t) && !ROMAN[t]).join(" ");
  const ka = core(pa);
  const kb = core(pb);
  if (ka && ka === kb && ka.replace(/ /g, "").length >= 3 && pa.length !== pb.length) {
    const extra = (pa.length > pb.length ? pa : pb).filter((t) => !ka.split(" ").includes(t));
    add(0.9, "suffix", `the same name with “${extra.join(" ")}” added`);
  }

  // Swapped parts: "Py Te" / "Te Py".
  if (
    pa.length > 1 &&
    pa.length === pb.length &&
    ca !== cb &&
    [...pa].sort().join(" ") === [...pb].sort().join(" ")
  )
    add(0.85, "swapped", "the same name parts in a different order");

  // One or two letters off, only where the name is long enough for that to be unusual.
  // Not where only the numbers differ: "shadow561" / "shadow961" are two random numbers.
  const dist = numbered ? 0 : levenshtein(ca, cb);
  const short = Math.min(ca.length, cb.length);
  if (dist > 0 && ((dist === 1 && short >= 5) || (dist === 2 && short >= 12)))
    add(dist === 1 ? 0.75 : 0.5, "typo", `${dist} letter${dist === 1 ? "" : "s"} apart (“${a}” / “${b}”)`);
  // Short names one letter apart ("Py Te" / "Py Ta" / "Py To"): a series made with letters. Plenty
  // of unrelated players collide on names this short, so it is a hint for the corp history to back.
  else if (dist === 1 && short >= 3) add(0.5, "short", `short names one letter apart (“${a}” / “${b}”)`);

  // A single name that is one part of a full name: "Quorks" / "Quorks Tadaruwa".
  const [one, full] = pa.length === 1 ? [pa, pb] : pb.length === 1 ? [pb, pa] : [null, null];
  if (one && full && full.length > 1 && full.includes(one[0] as string) && !common?.has(one[0] as string)) {
    const len = (one[0] as string).length;
    if (len >= 4) add(0.5, "single", `the single name “${one[0]}” is part of the other name`);
    else if (len === 3) add(0.4, "single", `the short name “${one[0]}” is part of the other name`);
  }

  // A shared distinctive part between two full names.
  if (pa.length > 1 && pb.length > 1) {
    const shared = pa.filter((t) => t.length >= 5 && !/^\d+$/.test(t) && pb.includes(t) && !common?.has(t));
    if (shared.length) add(0.4, "part", `shared name part “${shared[0]}”`);
  }

  return found.sort((x, y) => y.value - x.value)[0] ?? none;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Ids from this one on are assigned in creation order. */
const SEQUENTIAL_IDS = 2_100_000_000;
/** Ids this close were created within about an hour of each other. */
const ID_HOUR = 100;
const HOUR = 1 / 24;

/** Days between the two creations: from the birthdays, or estimated from the ids. */
function creationGap(f: AltFeatures): { days: number; ids?: number } | null {
  if (f.birthdayDeltaDays !== null) return { days: f.birthdayDeltaDays };
  if (!f.idA || !f.idB || f.idA < SEQUENTIAL_IDS || f.idB < SEQUENTIAL_IDS) return null;
  const ids = Math.abs(f.idA - f.idB);
  return ids <= ID_HOUR ? { days: HOUR / 2, ids } : null;
}

/** A character in a move crowd, for {@link crowdPlayers}. */
export interface CrowdMember {
  id: number;
  name: string | null;
  /** Unix seconds. */
  birthday: number | null;
}

/**
 * Crowds larger than this are not folded: a big corp's intake is many players whatever the names,
 * and the pair weight is negligible there either way.
 */
export const CROWD_FOLD_MAX = 40;

/**
 * One player's fleet: characters that joined or left the same player corp within minutes of each
 * other on this many separate days. Friends land in a new corp the same day, once its director
 * accepts them; one player clicking through their characters lands in the same minutes, every time.
 */
export const FLEET_OCCASIONS_MIN = 3;
/** ... in at least this many player corps, so one corp's mass moves do not make a fleet. */
export const FLEET_CORPS_MIN = 2;

/** How alike two names of one fleet must at least be: a naming scheme, another code or series word. */
const FLEET_NAME_MIN = 0.5;

/** Two characters of one fleet: linked by their moves, with names alike. */
function sameFleet(a: CrowdMember, b: CrowdMember, fleet?: (a: number, b: number) => boolean): boolean {
  return Boolean(
    fleet && a.name && b.name && fleet(a.id, b.id) && nameSimilarity(a.name, b.name).value >= FLEET_NAME_MIN,
  );
}

/** Ids this close were created within about a day of each other. */
const ID_DAY = 24 * ID_HOUR;

/** Created within a day of each other, by birthday or, without one, by id. */
function rolledTogether(a: CrowdMember, b: CrowdMember): boolean {
  if (a.birthday !== null && b.birthday !== null) return Math.abs(a.birthday - b.birthday) <= DAY;
  return a.id >= SEQUENTIAL_IDS && b.id >= SEQUENTIAL_IDS && Math.abs(a.id - b.id) <= ID_DAY;
}

/** Two characters of one set: created within a day of each other, with numbered or near-identical names. */
export function sameSet(a: CrowdMember, b: CrowdMember): boolean {
  return Boolean(a.name && b.name && rolledTogether(a, b) && nameSimilarity(a.name, b.name).value >= 0.9);
}

/**
 * How many players a crowd of characters that moved together stands for. A set of characters with
 * numbered or near-identical names, created within a day of each other ("zyc001" … "zyc014"), is
 * one player's and counts once: a multiboxer moving a dozen alts behind their main otherwise looks
 * like a squad of fourteen friends, and the group discount hides exactly the pairing that matters.
 * Characters with unrelated names each stay a player of their own, so a real squad keeps its discount,
 * unless they are one fleet: `fleet` links them (they moved together within minutes time and again,
 * see {@link FLEET_OCCASIONS_MIN}) and their names are alike. Moves alone do not tell a fleet from
 * a squad of friends that always moves as one; a name scheme does.
 */
export function crowdPlayers(
  members: readonly CrowdMember[],
  fleet?: (a: number, b: number) => boolean,
): number {
  const n = members.length;
  if (n < 2 || n > CROWD_FOLD_MAX) return n;
  const parent = members.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const a = members[i] as CrowdMember;
      const b = members[j] as CrowdMember;
      if (find(i) !== find(j) && (sameSet(a, b) || sameFleet(a, b, fleet))) parent[find(i)] = find(j);
    }
  return new Set(members.map((_, i) => find(i))).size;
}

const fmtGap = (days: number) =>
  days < HOUR
    ? `${Math.max(1, Math.round(days * 1440))} minute${Math.round(days * 1440) > 1 ? "s" : ""}`
    : days < 1
      ? `${Math.round(days * 24)} hour${Math.round(days * 24) === 1 ? "" : "s"}`
      : `${Math.round(days)} day${Math.round(days) === 1 ? "" : "s"}`;

/** How a name match reads at the start of a sentence. */
const NAME_KIND: Record<NameMatch, string> = {
  lookalike: "The same name in look-alike letters",
  initial: "The same name with another first letter",
  series: "Numbered names",
  suffix: "The same name with an addition",
  spelling: "The same name written differently",
  swapped: "The same name parts swapped",
  single: "A single name inside the other",
  typo: "Names a few letters apart",
  short: "Short names one letter or number apart",
  part: "A shared name part",
  scheme: "The same naming scheme",
  code: "The same name with another code",
  word: "The same name with another series word",
};

export function scoreAlt(f: AltFeatures): AltScore {
  const signals: Signal[] = [];

  // 1. Synchronous corp hopping – strongest public signal, discounted for block moves and NPC corps.
  // One shared move is what friends do; repetition is what counts. Moves within minutes weigh more
  // than within two days, leaving (one's own click) more than joining (accepted by a director), and
  // passing through a service corp for a day hardly at all.
  // Leaving one corp and joining the next at the same moment is one switch, not two: moves within a
  // day of each other count once, at the weight of the strongest.
  // Per corp, not per stint: a character that left and rejoined has two stints where the other has
  // one, and A→B must read the same as B→A.
  const corpSet = new Set<number>();
  const joinedIn = new Set(f.syncEvents.filter((e) => e.join).map((e) => e.corpId));
  const leftIn = new Set(f.syncEvents.filter((e) => e.leave).map((e) => e.corpId));
  const tightIn = new Set<number>();
  /** c: the move's crowd, unset for NPC corps (no group to measure). */
  const moves: { t: number | undefined; v: number; c?: number }[] = [];
  // Each move is weighed by its own crowd: one character's stint can match two of the other's (left
  // and rejoined), and the two sides must still read the same.
  const crowdsOf: number[] = [];
  for (const e of f.syncEvents) {
    const base = (e.npc ? 0.15 : 1) * (e.brief ? 0.2 : 1);
    const jc = e.joinCrowd ?? e.crowd;
    const lc = e.leaveCrowd ?? e.crowd;
    const j = e.join ? (e.joinTight === false ? 0.5 : 1) : 0;
    const l = e.leave ? (e.leaveTight === false ? 0.6 : 1.5) : 0;
    if (j + l === 0) continue;
    corpSet.add(e.corpId);
    if (e.joinTight || e.leaveTight) tightIn.add(e.corpId);
    const both = joinedIn.has(e.corpId) && leftIn.has(e.corpId) ? 1.2 : 1;
    const npc = e.npc ? undefined : 0;
    if (j) moves.push({ t: e.joinAt, v: base * Math.min(1, 2 / Math.max(2, jc)) * j * both, c: npc ?? jc });
    if (l) moves.push({ t: e.leaveAt, v: base * Math.min(1, 2 / Math.max(2, lc)) * l * both, c: npc ?? lc });
  }
  const timed = moves.filter((m) => m.t !== undefined).sort((a, b) => (a.t as number) - (b.t as number));
  const untimed = moves.filter((m) => m.t === undefined);
  let s = untimed.reduce((sum, m) => sum + m.v, 0);
  for (const m of untimed) if (m.c !== undefined) crowdsOf.push(m.c);
  for (let i = 0; i < timed.length; ) {
    let k = i;
    let v = 0;
    let c = Number.POSITIVE_INFINITY;
    while (k < timed.length && (timed[k]?.t as number) - (timed[i]?.t as number) <= DAY) {
      v = Math.max(v, timed[k]?.v ?? 0);
      c = Math.min(c, timed[k]?.c ?? Number.POSITIVE_INFINITY);
      k++;
    }
    s += v;
    if (Number.isFinite(c)) crowdsOf.push(c);
    i = k;
  }
  const corps = corpSet.size;
  const tight = tightIn.size;
  // Careers mostly in separate corps: the few moves together are friends meeting up, not one player
  // moving characters. The coincidences are explained, so they count less (and "separate careers"
  // still counts against on top).
  const careerShare = f.career && f.career.bothDays >= 365 ? f.career.togetherDays / f.career.bothDays : null;
  const apartFactor = careerShare !== null && careerShare < 0.4 ? 0.4 + 1.5 * careerShare : 1;
  if (s > 0) {
    // A group that always moves together (a squad hopping corps) fits every member equally well:
    // the larger the usual crowd, the less the pairing says about these two in particular.
    const crowds = crowdsOf.sort((a, b) => a - b);
    const typical = crowds.length ? (crowds[Math.floor((crowds.length - 1) / 2)] as number) : 2;
    const group = Math.min(1, 3 / Math.max(2, typical));
    // Not one move within minutes: a corp has to accept an application, so a group moving on
    // together lands in the same two days as a matter of course; one player clicking through their
    // characters moves within minutes. Without that, the moves count for little more than half.
    const timingKnown = f.syncEvents.some((e) => e.joinTight !== undefined || e.leaveTight !== undefined);
    const loose = timingKnown && tight === 0;
    const pts = SIGNAL_MAX.sync * group * ((s * s) / (s * s + 6)) * (loose ? 0.55 : 1) * apartFactor;
    const joins = joinedIn.size;
    const leaves = leftIn.size;
    const batched = Math.max(0, ...f.syncEvents.map((e) => e.batched ?? 0));
    if (pts >= 0.5)
      signals.push({
        key: "sync",
        label: "Synchronous corp moves",
        points: round(pts),
        max: SIGNAL_MAX.sync,
        detail: `Joined ${joins}× and left ${leaves}× the same corp within 48 h, across ${corps} corporation${corps === 1 ? "" : "s"}${tight ? ` (${tight}× within minutes)` : loose ? ", never within minutes of each other" : ""}${typical > 3 ? `; usually ${typical} players moved in the same window, so a group rather than a pair` : ""}${batched ? `; ${batched + 1} of the characters moving along count as one player: a numbered set created the same day, or a fleet moving within minutes time and again` : ""}${apartFactor < 1 ? "; otherwise mostly in separate corps, so friends meeting up as much as one player" : ""}`,
      });
  }

  // 2. Created close together. Birthdays are exact to the second, so characters rolled one after
  // another in one session show up minutes apart, which friends starting together rarely manage.
  // Without birthdays (biomassed characters) the ids stand in.
  const gap = creationGap(f);
  if (gap && gap.days <= 14) {
    const d = gap.days;
    let pts = d <= HOUR ? 15 : d <= 1 ? 10 : d <= 7 ? 6 : 3;
    if (f.sameFirstCorp) pts += 5;
    signals.push({
      key: "creation",
      label: "Created close together",
      points: Math.min(pts, SIGNAL_MAX.creation),
      max: SIGNAL_MAX.creation,
      detail: `${gap.ids !== undefined ? `Character ids ${gap.ids} apart, so created within about an hour (no birthday on record)` : `Created ${fmtGap(d)} apart`}${f.sameFirstCorp ? ", same starter corp" : ""}`,
    });
  }

  // 3. Flying together: share of the killmails, weighted towards small gangs.
  // The share is taken of the less active character's killmails, but only counts that are complete
  // (fetched from zKillboard) can serve: an unfetched count is a lower bound and would inflate the
  // share. With neither complete the larger count is the base. Either way the pair scores the same
  // from both sides.
  const known = [
    f.killmailsAKnown !== false ? f.killmailsA : null,
    f.killmailsB !== null && f.killmailsB >= f.sharedKills ? f.killmailsB : null,
  ].filter((n): n is number => n !== null);
  const bKnown = known.length === 2;
  if (f.sharedKills > 0) {
    const small = f.sharedGangs?.small ?? 0;
    const mid = f.sharedGangs ? f.sharedGangs.mid : f.sharedKills;
    const weight = small + 0.4 * mid + 0.1 * Math.max(0, f.sharedKills - small - mid);
    const base = Math.max(
      1,
      known.length
        ? Math.min(...known)
        : Math.max(f.killmailsA, f.killmailsB ?? f.killmailsBOnRecord ?? 0, f.sharedKills),
    );
    const ratio = Math.min(1, f.sharedKills / base);
    const gang = Math.min(1, weight / f.sharedKills);
    const pts = SIGNAL_MAX.killmails * ratio * gang * (1 - Math.exp(-weight / 3));
    if (pts >= 0.5) {
      signals.push({
        key: "killmails",
        label: "Fly together",
        points: round(pts),
        max: SIGNAL_MAX.killmails,
        detail: `${f.sharedKills} shared kills${f.sharedGangs ? ` (${small} in gangs of up to 5)` : ""} = ${Math.round(ratio * 100)}% of ${bKnown ? "the less active character's killmails" : "the killmails on record"}`,
      });
    }
  }

  // 4. Same hours of activity. The hours come from the killmails on record, so hours that mostly
  // stem from the shared kills prove nothing new; only activity apart counts, on both sides alike.
  const ta = f.hoursA.reduce((a, b) => a + b, 0);
  const tb = f.hoursB.reduce((a, b) => a + b, 0);
  const independent = Math.max(
    0,
    Math.min(1 - f.sharedKills / Math.max(1, ta), 1 - f.sharedKills / Math.max(1, tb)),
  );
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

  // 5. Similar names. Never enough on its own (max 30 < ALT_MIN_SCORE): many players share a
  // word, and number farms are sold on. Together with a second signal it is strong.
  const n = nameSimilarity(f.nameA, f.nameB, f.commonNameParts);
  if (n.reason && n.value >= 0.4) {
    signals.push({
      key: "name",
      label: n.kind === "series" ? "Numbered names" : "Similar names",
      points: round(SIGNAL_MAX.name * n.value),
      max: SIGNAL_MAX.name,
      detail: n.reason,
    });
  }

  // 6. Small corps together. A corp of one to five is nearly always one player's (holding, alt or
  // tax corp), so time spent in it together says a lot, more so when one of the two runs it. Big
  // corps say nothing here. The best corp counts fully, further ones a quarter.
  // The size is the larger of today's and the one back then: corps shrink when players leave, and a
  // PvP corp of thirty that is down to five today is no private corp.
  // A set of characters rolled together that joins, within minutes, the corp the other one runs is
  // one player bringing a fleet home, whatever the corp's size (up to FOUNDER_CORP_MAX): friends do
  // not create a dozen numbered characters for someone else's corp. It counts from the first day.
  const corps6 = (f.sharedCorps ?? [])
    .map((c) => {
      const members = corpSizeThen(c);
      const size = corpSizePoints(members);
      const founder = c.role && (c.set ?? 0) >= FOUNDER_SET_MIN ? FOUNDER_SET_POINTS : 0;
      // A player's own corp holds their characters for years; friends found a small corp, or
      // join one, for a few months. Full weight after two years.
      const duration = 0.15 + 0.85 * Math.min(1, c.overlapDays / 730) ** 0.6;
      const role = c.role && members <= 10 ? 8 : 0;
      const shared = size === 0 || c.overlapDays < 1 ? 0 : (size + role) * duration;
      if (shared === 0 && founder === 0) return null;
      return { c, members, pts: Math.max(shared, founder), founder: founder > shared };
    })
    .filter((x) => x !== null)
    .sort((a, b) => b.pts - a.pts);
  if (corps6.length) {
    const [best, ...rest] = corps6 as [(typeof corps6)[number], ...typeof corps6];
    // Many corps shared are the "same corps along the way" signal; counted here too, twice.
    const onPath = (f.career?.sharedCorps ?? 0) >= PATH_MIN_CORPS;
    const pts = Math.min(
      SIGNAL_MAX.corp,
      best.pts + (onPath ? 0 : 0.25 * rest.reduce((sum, x) => sum + x.pts, 0)),
    );
    const c = best.c;
    const size =
      best.members > c.members
        ? `${c.members} member${c.members === 1 ? "" : "s"} today, but ${(c.passed ?? 0) >= PUBLIC_CORP_PASSED && (c.passed ?? 0) >= Math.round(c.peers ?? 0) ? `${c.passed} players passed through` : `about ${Math.round(c.peers ?? 0)} players were members at a time`} while both were there`
        : `${c.members} member${c.members === 1 ? "" : "s"}`;
    const runs = c.role === "ceo" ? "CEO" : "creator";
    if (pts >= 0.5 && best.founder)
      signals.push({
        key: "corp",
        label: "Set joined their corp",
        points: round(pts),
        max: SIGNAL_MAX.corp,
        detail: `A set of ${c.set} characters created together, one of the two among them, joined ${c.corpName ?? `#${c.corpId}`} (${c.members} member${c.members === 1 ? "" : "s"}) within minutes; the other is its ${runs}${rest.length ? `; ${rest.length} more small corp${rest.length === 1 ? "" : "s"} shared` : ""}`,
      });
    else if (pts >= 0.5)
      signals.push({
        key: "corp",
        label: "Small corp together",
        points: round(pts),
        max: SIGNAL_MAX.corp,
        detail: `Together in ${c.corpName ?? `#${c.corpId}`} (${size}) for ${fmtSpan(c.overlapDays)}${c.role ? `; one of the two is its ${runs}` : ""}${rest.length ? `; ${rest.length} more small corp${rest.length === 1 ? "" : "s"} shared` : ""}`,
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

  // 7b. One batch of characters: a numbered or near-identical name together with creation close
  // together, the same player corp or corp moves within minutes. Each alone has innocent
  // explanations; together they describe one player rolling and moving a set of characters, which
  // friends do not. The strongest part counts, a second one adds 10.
  // A name that is only alike (written differently, parts swapped, a single name inside a full one,
  // short names one letter apart, one naming scheme, another code or series word)
  // needs the corp history to back it up: shared corps or moves, not the creation date alone.
  const strongName = n.value >= 0.9;
  const alikeName =
    n.kind === "spelling" ||
    n.kind === "swapped" ||
    n.kind === "single" ||
    n.kind === "short" ||
    n.kind === "scheme" ||
    n.kind === "code" ||
    n.kind === "word";
  if (n.kind && (strongName || alikeName)) {
    const moves = f.syncEvents.filter((e) => e.joinTight || e.leaveTight).length;
    const together = Boolean(f.sameCorp) || (f.career?.togetherDays ?? 0) >= 1;
    const d = gap?.days ?? null;
    const parts = [
      d !== null && d <= HOUR && { pts: 20, text: `created ${fmtGap(d)} apart` },
      d !== null && d > HOUR && d <= 2 && { pts: 15, text: `created ${fmtGap(d)} apart` },
      d !== null && d > 2 && d <= 30 && { pts: 8, text: `created ${fmtGap(d)} apart` },
      together && { pts: 15, text: f.sameCorp ? "in the same corp" : "in the same corp before" },
      moves > 0 && {
        pts: moves >= 3 ? 25 : 12,
        text: `moved corp within minutes of each other${moves > 1 ? ` ${moves}×` : ""}`,
      },
    ].filter((x): x is { pts: number; text: string } => Boolean(x));
    if (parts.length && (strongName || together || moves > 0)) {
      const best = Math.max(...parts.map((x) => x.pts));
      signals.push({
        key: "batch",
        label: strongName ? "One batch of characters" : "Name and corp history match",
        points: Math.min(SIGNAL_MAX.batch, best + (parts.length > 1 ? 10 : 0)),
        max: SIGNAL_MAX.batch,
        detail: `${NAME_KIND[n.kind]}, ${parts.map((x) => x.text).join(", ")}`,
      });
    }
  }

  // 8. The same corps along the way: members of many different corps at the same time. One player
  // takes their characters along from corp to corp; friends share a corp or two, rarely four or more.
  // Friends follow each other too: one applies after the other and waits to be accepted, hours or
  // days later. One player moving their characters does it in one session, so the path counts in
  // full only once at least one move was within minutes of the other.
  const path = f.career?.sharedCorps ?? 0;
  if (path >= PATH_MIN_CORPS) {
    const keyboard = f.syncEvents.some((e) => e.joinTight || e.leaveTight);
    const full = Math.min(SIGNAL_MAX.path, [6, 10, 13][path - PATH_MIN_CORPS] ?? SIGNAL_MAX.path);
    // Without it, a few points and never enough to back anything up (see evidenceKinds).
    const pts = round(keyboard ? full : Math.min(4, full * 0.35));
    if (pts >= 0.5)
      signals.push({
        key: "path",
        label: "The same corps along the way",
        points: pts,
        max: SIGNAL_MAX.path,
        detail: `Members of the same ${path} player corporations at the same time, each for at least a week${keyboard ? "" : "; never moving within minutes of each other, as friends following each other do"}`,
      });
  }

  // 9. Separate careers count against: in the same corp only a small part of the time both were in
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
  // A loosely similar name (a shared rare part, a typo) does not lift the cap; a series does.
  // Activity counts up to 20 points plus the identity evidence it stands on: flying together is what
  // alts do but also what every corp mate does, so it can confirm an identity signal, not replace
  // one. A few points of identity (created days apart, a mid-size corp) lift it only a little.
  const anchor = signals
    .filter((x) => IDENTITY.includes(x.key) && (x.key !== "name" || x.points >= 20))
    .reduce((sum, x) => sum + x.points, 0);
  const allowed = ACTIVITY_ONLY_CAP + Math.max(0, anchor);
  if (activity > allowed) {
    total = identity + allowed;
    note =
      anchor < 5
        ? `Held at ${ACTIVITY_ONLY_CAP} points for activity: flying together and similar hours alone fit any corp mate.`
        : `Activity held at ${Math.round(allowed)} points: flying together only counts as far as other evidence backs it.`;
  }
  const score = Math.max(0, Math.min(100, Math.round(total + against)));
  return note ? { score, signals, note } : { score, signals };
}
