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
   * numbered set of characters rolled together counts once; see {@link crowdPlayers}.
   */
  crowd: number;
  /** Characters of the crowd that were folded into one player each because they are one set. */
  batched?: number;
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
const IDENTITY: SignalKey[] = ["sync", "creation", "name", "batch", "corp"];

export const SIGNAL_MAX: Record<SignalKey, number> = {
  sync: 55,
  creation: 20,
  killmails: 20,
  timezone: 10,
  name: 30,
  batch: 25,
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
  | "part";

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

/** Ids this close were created within about a day of each other. */
const ID_DAY = 24 * ID_HOUR;

/** Created within a day of each other, by birthday or, without one, by id. */
function rolledTogether(a: CrowdMember, b: CrowdMember): boolean {
  if (a.birthday !== null && b.birthday !== null) return Math.abs(a.birthday - b.birthday) <= DAY;
  return a.id >= SEQUENTIAL_IDS && b.id >= SEQUENTIAL_IDS && Math.abs(a.id - b.id) <= ID_DAY;
}

/**
 * How many players a crowd of characters that moved together stands for. A set of characters with
 * numbered or near-identical names, created within a day of each other ("zyc001" … "zyc014"), is
 * one player's and counts once: a multiboxer moving a dozen alts behind their main otherwise looks
 * like a squad of fourteen friends, and the group discount hides exactly the pairing that matters.
 * Characters with unrelated names each stay a player of their own, so a real squad keeps its discount.
 */
export function crowdPlayers(members: readonly CrowdMember[]): number {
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
      if (!a.name || !b.name || find(i) === find(j) || !rolledTogether(a, b)) continue;
      if (nameSimilarity(a.name, b.name).value >= 0.9) parent[find(i)] = find(j);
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
};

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
    const batched = Math.max(0, ...f.syncEvents.map((e) => e.batched ?? 0));
    if (pts >= 0.5)
      signals.push({
        key: "sync",
        label: "Synchronous corp moves",
        points: round(pts),
        max: SIGNAL_MAX.sync,
        detail: `Joined ${joins}× and left ${leaves}× the same corp within 48 h, across ${corps} corporation${corps === 1 ? "" : "s"}${tight ? ` (${tight}× within minutes)` : ""}${typical > 3 ? `; usually ${typical} players moved in the same window, so a group rather than a pair` : ""}${batched ? `; ${batched + 1} of the characters moving along are one numbered set created the same day, counted as one player` : ""}`,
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

  // 7b. One batch of characters: a numbered or near-identical name together with creation close
  // together, the same player corp or corp moves within minutes. Each alone has innocent
  // explanations; together they describe one player rolling and moving a set of characters, which
  // friends do not. The strongest part counts, a second one adds 10.
  // A name that is only alike (written differently, parts swapped, a single name inside a full one,
  // short names one letter apart)
  // needs the corp history to back it up: shared corps or moves, not the creation date alone.
  const strongName = n.value >= 0.9;
  const alikeName =
    n.kind === "spelling" || n.kind === "swapped" || n.kind === "single" || n.kind === "short";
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
  // A loosely similar name (a shared rare part, a typo) does not lift the cap; a series does.
  const anchor = signals
    .filter((x) => IDENTITY.includes(x.key) && (x.key !== "name" || x.points >= 20))
    .reduce((sum, x) => sum + x.points, 0);
  if (anchor < 5 && activity > ACTIVITY_ONLY_CAP) {
    total = identity + ACTIVITY_ONLY_CAP;
    note = `Held at ${ACTIVITY_ONLY_CAP} points for activity: flying together and similar hours alone fit any corp mate.`;
  }
  const score = Math.max(0, Math.min(100, Math.round(total + against)));
  return note ? { score, signals, note } : { score, signals };
}
