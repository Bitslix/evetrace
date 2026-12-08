/**
 * Recruitment status of a corporation. EVE's in-game recruitment adverts are not exposed through
 * ESI, so this reads the public sources there are: what the corporation writes about itself in its
 * description, adverts on the official forum's recruitment boards, and who has actually joined.
 */

/** EVE descriptions are client "HTML" (font/color tags, <br>), sometimes stored as a Python u'' literal. */
export function plainDescription(raw: string | null | undefined): string {
  if (!raw) return "";
  let d = raw.trim();
  if (/^u?'[\s\S]*'$/.test(d)) d = d.replace(/^u?'/, "").replace(/'$/, "");
  return d
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/\\n/g, "\n")
    .replace(/\\'/g, "'")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?(p|div|li)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Character type ids in showinfo links (all races/genders, plus the generic one). */
const isCharacterType = (t: number) => (t >= 1373 && t <= 1386) || t === 34574;

export interface RecruitmentLink {
  kind: "character" | "channel" | "discord" | "web";
  label: string;
  /** character id, or URL */
  target: string;
}

const CLOSED = [
  /recruit(?:ment|ing)?\s*(?:is\s*)?(?:currently\s*|now\s*|temporarily\s*)?(?:closed|paused|on\s+hold|suspended|frozen)/i,
  /(?:closed|paused|no)\s+recruit(?:ment|ing)/i,
  /not\s+(?:currently\s+|actively\s+)?recruiting/i,
  /no\s+longer\s+recruiting/i,
  /recruit(?:ment|ing)?\s*(?:is\s*)?(?:currently\s*)?not\s+open/i,
  /recruit(?:ment|ing)?\s*(?:status)?\s*[:\-–]+\s*(?:closed|off|none|no)\b/i,
  /not\s+(?:currently\s+)?(?:accepting|taking|looking\s+for)\s+(?:any\s+)?(?:new\s+)?(?:members|pilots|applications|recruits)/i,
  /(?:invit(?:e|ation)[-\s]only|by\s+invitation)/i,
  /набор\s+(?:закрыт|приостановлен)/i,
  /rekrutierung\s+(?:ist\s+)?geschlossen/i,
  /recrutement\s+(?:est\s+)?ferm[ée]/i,
];

/** Strongest first: the first hit is the phrase quoted as evidence. */
const OPEN = [
  /\brecruit(?:ment|ing)?\s*(?:status)?\s*(?:is\s*)?[:\-–]?\s*(?:open|on)\b/i,
  /\b(?:now|actively|currently|always)\s+recruiting\b/i,
  /\bnow\s+hiring\b/i,
  /\blooking\s+for\s+(?:[\w-]+\s+){0,3}?(?:pilots|members|players|capsuleers|people|miners|industrialists)/i,
  /\baccepting\s+(?:new\s+)?(?:applications|members|pilots)/i,
  /\bjoin\s+us\b/i,
  /\brecruiting\b/i,
  /\bnew\s*bros?\s+(?:are\s+)?welcome\b/i,
  /набор|вступить|ищем/i,
  /rekrut|wir\s+suchen|bewerb/i,
  /recrut|reclut/i,
  /招募|招人|招新/,
  /\brecruit(?:ment|ers?)\b/i,
  /\bapply\b|\bapplications?\b/i,
];

/** Lines worth quoting as "the recruitment text": status, requirements, offers, contact. */
const RELEVANT =
  /recruit|join|apply|applica|hiring|looking\s+for|requirement|require|we\s+offer|offer|welcome|\bsp\b|skill\s*points|discord|teamspeak|mumble|channel|contact|convo|evemail|timezone|\btz\b|api|esi|seat|набор|вступ|ищем|rekrut|bewerb|wir\s+suchen|recrut|reclut|招/i;

const TIMEZONES: [RegExp, string][] = [
  [/\b(?:eu|euro?)\s*-?\s*tz\b|\beutz\b|\beu\s+time/i, "EU TZ"],
  [/\b(?:us|na)\s*-?\s*tz\b|\b(?:us|na)tz\b|\bus\s+time/i, "US TZ"],
  [/\b(?:au|aus|oce|oceanic)\s*-?\s*tz\b|\b(?:au|oce)tz\b/i, "AU TZ"],
  [/\bru\s*-?\s*tz\b|\brutz\b/i, "RU TZ"],
  [/\b(?:cn|china|asia)\s*-?\s*tz\b/i, "Asia TZ"],
];

const FOCUS: [RegExp, string][] = [
  [/\bpvp\b|\bpew\b|\bsmall\s+gang\b|\bfleet\s+fights?\b/i, "PvP"],
  [/\bpve\b|\bmissions?\b|\bratting\b|\bcombat\s+sites?\b/i, "PvE"],
  [/\bmining\b|\bminers?\b|\bore\b|\bice\s+mining\b/i, "Mining"],
  [/\bindustr(?:y|ial|ialists?)\b|\bmanufactur|\bproduction\b|\bresearch\b/i, "Industry"],
  [/\bwormholes?\b|\bw-?space\b|\bj-?space\b/i, "Wormholes"],
  [/\bnull\s*-?sec\b|\bnullsec\b|\b0\.0\b|\bsov(?:ereignty)?\b/i, "Nullsec"],
  [/\blow\s*-?sec\b/i, "Lowsec"],
  [/\bhigh\s*-?sec\b|\bhisec\b/i, "Highsec"],
  [/\bfaction\s+warfare\b|\bfw\b|\bmilitia\b/i, "Faction warfare"],
  [/\bincursions?\b/i, "Incursions"],
  [/\babyss(?:al)?\b/i, "Abyssal"],
  [/\bexploration\b|\bexplorers?\b|\bhacking\b/i, "Exploration"],
  [/\bpirat(?:e|es|ing|cy)\b/i, "Piracy"],
  [/\bmercenar(?:y|ies)\b|\bmercs?\b/i, "Mercenary"],
  [/\btrad(?:e|ing|ers?)\b|\bstation\s+trading\b|\bhauling\b/i, "Trading"],
  [/\bnew\s*bros?\b|\bnew\s+players?\b|\bbeginners?\b|\bnewbies?\b/i, "New-player friendly"],
];

const LANGUAGES: [RegExp, string][] = [
  [/\bgerman\b|\bdeutsch|\bdeutsche\b/i, "German"],
  [/\bfrench\b|\bfran[çc]ais/i, "French"],
  [/\bspanish\b|\bespa[ñn]ol/i, "Spanish"],
  [/\bportugu[eê]s[e]?\b|\bbrazil/i, "Portuguese"],
  [/\brussian\b|[а-яё]{4,}/i, "Russian"],
  [/\bchinese\b|[一-鿿]{2,}/, "Chinese"],
  [/\bpolish\b|\bpolsk/i, "Polish"],
  [/\bitalian\b|\bitaliano\b/i, "Italian"],
  [/\bdutch\b|\bnederlands/i, "Dutch"],
  [/\bjapanese\b|[぀-ヿ]{2,}/, "Japanese"],
];

export type RecruitmentStatus =
  /** The description or a forum advert says recruitment is open, and people have joined lately. */
  | "open"
  /** The description or a forum advert invites applications, but nobody has joined in 90 days. */
  | "advertised"
  /** The description says recruitment is closed or invite only. */
  | "closed"
  /** No word about recruitment, but enough members joined lately to call it an open door. */
  | "intake"
  /** No word about recruitment and too few joins to read anything into them. */
  | "quiet";

/**
 * Joins in 60 days that make a corporation "taking members" when nothing else says so. One or two
 * joins are friends and alts; five or more strangers in two months look like an open door.
 */
export const INTAKE_MIN_JOINS = 5;

export interface RecruitmentIntake {
  joined30: number;
  joined60: number;
  joined90: number;
  /** Joiners in the last 90 days whose character was at most 30 days old at the time. */
  freshJoins90: number;
  /** A thread of this corporation on the forum's recruitment boards with a post in the last half year. */
  forumAd?: boolean;
}

export interface Recruitment {
  status: RecruitmentStatus;
  /** What the description says, if anything. */
  stated: "open" | "closed" | null;
  /** The corporation has a current advert on the forum's recruitment boards. */
  forumAd: boolean;
  /** The phrase that decided `stated`, quoted from the description. */
  evidence: string | null;
  /** Description paragraphs about recruitment, in order. Empty when nothing matched. */
  excerpt: string[];
  links: RecruitmentLink[];
  timezones: string[];
  focus: string[];
  languages: string[];
  /** Minimum skill points mentioned ("5m SP", "20 mil SP"), in millions. */
  minSpMillions: number | null;
}

/** Quote the sentence around a regex hit, trimmed to something a badge tooltip can hold. */
function quote(text: string, re: RegExp): string | null {
  const m = re.exec(text);
  if (!m) return null;
  const lineStart = text.lastIndexOf("\n", m.index) + 1;
  const nl = text.indexOf("\n", m.index);
  const lineEnd = nl === -1 ? text.length : nl;
  let start = Math.max(lineStart, m.index - 80);
  let end = Math.min(lineEnd, m.index + m[0].length + 100);
  // Cut at word boundaries and mark the cut, never mid-word.
  if (start > lineStart) start = Math.min(m.index, text.indexOf(" ", start) + 1 || m.index);
  if (end < lineEnd) end = Math.max(m.index + m[0].length, text.lastIndexOf(" ", end));
  const body = text.slice(start, end).trim();
  return `${start > lineStart ? "…" : ""}${body}${end < lineEnd ? "…" : ""}`;
}

function extractLinks(raw: string, text: string): RecruitmentLink[] {
  const out = new Map<string, RecruitmentLink>();
  for (const m of raw.matchAll(/<a\s+href=["']?([^"'>]+)["']?[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1] ?? "";
    const label = plainDescription(m[2] ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const info = /^showinfo:(\d+)\/\/(\d+)/i.exec(href);
    if (info && isCharacterType(Number(info[1]))) {
      out.set(`c:${info[2]}`, {
        kind: "character",
        label: label || `#${info[2]}`,
        target: info[2] as string,
      });
    } else if (/^joinChannel:/i.test(href) && label) {
      out.set(`ch:${label.toLowerCase()}`, { kind: "channel", label, target: href });
    } else if (/^https?:\/\/(?:www\.)?discord(?:app)?\.(?:gg|com)\//i.test(href)) {
      out.set(`d:${href}`, { kind: "discord", label: label || href, target: href });
    }
  }
  // Discord invites pasted as plain text.
  for (const m of text.matchAll(
    /\b(?:https?:\/\/)?(?:www\.)?discord(?:app)?\.(?:gg|com\/invite)\/[\w-]+/gi,
  )) {
    const url = m[0].startsWith("http") ? m[0] : `https://${m[0]}`;
    if (![...out.values()].some((l) => l.target === url))
      out.set(`d:${url}`, { kind: "discord", label: m[0], target: url });
  }
  // In-game channels named in text: Join "Sheldon Public" / channel: Foo Recruitment.
  for (const m of text.matchAll(/(?:join|channel)[:\s]+["“']([^"”'\n]{3,40})["”']/gi)) {
    const label = (m[1] as string).trim();
    if (!out.has(`ch:${label.toLowerCase()}`))
      out.set(`ch:${label.toLowerCase()}`, { kind: "channel", label, target: "" });
  }
  return [...out.values()];
}

function minSp(text: string): number | null {
  let best: number | null = null;
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*(m|mil|mill|million|kk)?\s*\+?\s*sp\b/gi)) {
    const n = Number((m[1] as string).replace(",", "."));
    // "5m SP" / "20 mil SP" are millions; a bare number only counts as a full value ("5000000 SP").
    const v = m[2] ? n : n >= 100_000 ? n / 1_000_000 : null;
    if (v !== null && v > 0 && v < 1000 && (best === null || v < best)) best = v;
  }
  return best;
}

export function assessRecruitment(
  rawDescription: string | null | undefined,
  intake: RecruitmentIntake,
): Recruitment {
  const raw = rawDescription ?? "";
  const text = plainDescription(raw);

  const closedRe = CLOSED.find((re) => re.test(text));
  const openRe = closedRe ? undefined : OPEN.find((re) => re.test(text));
  const stated = closedRe ? "closed" : openRe ? "open" : null;
  const evidence = closedRe ? quote(text, closedRe) : openRe ? quote(text, openRe) : null;

  const paragraphs = text.split(/\n\s*\n/).flatMap((p) => (p.length > 600 ? p.split("\n") : [p]));
  const excerpt = paragraphs
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && RELEVANT.test(p))
    .slice(0, 8);

  const pick = (list: [RegExp, string][]) => list.filter(([re]) => re.test(text)).map(([, label]) => label);

  const forumAd = intake.forumAd ?? false;
  let status: RecruitmentStatus;
  if (stated === "closed") status = "closed";
  else if (stated === "open" || forumAd) status = intake.joined90 > 0 ? "open" : "advertised";
  else status = intake.joined60 >= INTAKE_MIN_JOINS ? "intake" : "quiet";

  return {
    status,
    stated,
    forumAd,
    evidence,
    excerpt,
    links: extractLinks(raw, text),
    timezones: pick(TIMEZONES),
    focus: pick(FOCUS),
    languages: pick(LANGUAGES),
    minSpMillions: minSp(text),
  };
}
