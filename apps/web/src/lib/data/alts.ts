import "server-only";
import {
  ALT_MIN_SCORE,
  type AltFeatures,
  type AltScore,
  type CareerStint,
  CROWD_FOLD_MAX,
  type CrowdMember,
  careerOverlap,
  crowdPlayers,
  INITIAL_REST_MIN,
  isPlaceholderName,
  nameParts,
  nameSimilarity,
  type SharedCorp,
  type SyncEvent,
  scoreAlt,
} from "@evetrace/analysis";
import { NPC_CORP_MAX_ID } from "@evetrace/shared";
import { cacheLife, cacheTag } from "next/cache";
import { all } from "./db";

const WINDOW = 48 * 3600;
/** Two moves this close were most likely made by one player at one keyboard. */
const TIGHT = 15 * 60;
/** Both stints shorter than this: passing through a service or transit corp. */
const BRIEF = 3 * 86_400;
const DAY = 86_400;
/** Corps up to this size count as "small" for shared membership. */
const SMALL_CORP = 25;

export interface Profile {
  id: number;
  name: string | null;
  birthday: number | null;
  corpId: number | null;
  corpName: string | null;
  biomassed: boolean;
  firstCorp: number | null;
  killmails: number;
  /** The character's own killmails were fetched from zKillboard, so `killmails` is not just co-flown ones. */
  killmailsKnown: boolean;
  hours: number[];
}

const list = (ids: number[]) => ids.map(() => "?").join(",") || "null";

/** Everything per character the pair scoring needs, in a handful of batched queries. */
export function loadProfiles(ids: number[]): Map<number, Profile> {
  const out = new Map<number, Profile>();
  if (ids.length === 0) return out;
  for (const r of all<{
    id: number;
    name: string | null;
    birthday: number | null;
    corpId: number | null;
    corpName: string | null;
    biomassed: number;
  }>(
    `select c.id, c.name, c.birthday, c.corporation_id corpId, co.name corpName, c.is_biomassed biomassed
     from characters c left join corporations co on co.id = c.corporation_id where c.id in (${list(ids)})`,
    ...ids,
  ))
    out.set(r.id, {
      ...r,
      biomassed: Boolean(r.biomassed),
      firstCorp: null,
      killmails: 0,
      killmailsKnown: false,
      hours: new Array(24).fill(0),
    });
  for (const r of all<{ key: string }>(
    `select key from kv_cache where key in (${list(ids)})`,
    ...ids.map((id) => `killmail-backfill:character:${id}`),
  )) {
    const p = out.get(Number(r.key.split(":").pop()));
    if (p) p.killmailsKnown = true;
  }
  for (const r of all<{ id: number; corp: number }>(
    `select character_id id, corporation_id corp from (
       select character_id, corporation_id, row_number() over (partition by character_id order by record_id) rn
       from char_corp_history where character_id in (${list(ids)})) where rn = 1`,
    ...ids,
  )) {
    const p = out.get(r.id);
    if (p) p.firstCorp = r.corp;
  }
  for (const r of all<{ id: number; h: number; n: number }>(
    `select character_id id, hour h, sum(kills + losses) n from activity_hourly where character_id in (${list(ids)}) group by id, h`,
    ...ids,
  )) {
    const p = out.get(r.id);
    if (p) {
      p.hours[r.h] = r.n;
      p.killmails += r.n;
    }
  }
  return out;
}

/** Both stints in the corp were shorter than {@link BRIEF}. */
const BRIEF_BOTH = `(coalesce(m.end_date, unixepoch()) - m.start_date < ${BRIEF}
            and coalesce(o.end_date, unixepoch()) - o.start_date < ${BRIEF})`;

/**
 * Join/leave events the main shares with other characters in player corps (±48 h), with the
 * size of the crowd that moved in the same window so block moves get discounted.
 */
export function syncEvents(mainId: number, others: number[] | null): Map<number, SyncEvent[]> {
  return syncEventsMany([mainId], others).get(mainId) ?? new Map();
}

/**
 * {@link syncEvents} for several mains in one query: main → other → shared events. Used by the
 * corp cluster scan, which would otherwise issue one query per member.
 */
export function syncEventsMany(
  mainIds: number[],
  others: number[] | null,
): Map<number, Map<number, SyncEvent[]>> {
  const restrict = others ? `and o.character_id in (${list(others)})` : "";
  const args = [...mainIds, ...(others ?? [])];
  const mains = list(mainIds);
  const rows = all<{
    main: number;
    other: number;
    corp: number;
    rid: number;
    kind: "j" | "l";
    crowd: number;
    tcrowd: number;
    tight: number;
    brief: number;
    at: number;
  }>(
    `select m.character_id main, o.character_id other, m.corporation_id corp, m.record_id rid, 'j' kind,
            (select count(distinct x.character_id) from char_corp_history x
              where x.corporation_id = m.corporation_id and x.start_date between m.start_date - ${WINDOW} and m.start_date + ${WINDOW}) crowd,
            (select count(distinct x.character_id) from char_corp_history x
              where x.corporation_id = m.corporation_id and x.start_date between m.start_date - ${TIGHT} and m.start_date + ${TIGHT}) tcrowd,
            abs(o.start_date - m.start_date) <= ${TIGHT} tight, ${BRIEF_BOTH} brief, m.start_date at
     from char_corp_history m
     join char_corp_history o on o.corporation_id = m.corporation_id and o.character_id != m.character_id
       and o.start_date between m.start_date - ${WINDOW} and m.start_date + ${WINDOW}
     where m.character_id in (${mains}) and m.corporation_id > ${NPC_CORP_MAX_ID} ${restrict}
     union all
     select m.character_id, o.character_id, m.corporation_id, m.record_id, 'l',
            (select count(distinct x.character_id) from char_corp_history x
              where x.corporation_id = m.corporation_id and x.end_date between m.end_date - ${WINDOW} and m.end_date + ${WINDOW}),
            (select count(distinct x.character_id) from char_corp_history x
              where x.corporation_id = m.corporation_id and x.end_date between m.end_date - ${TIGHT} and m.end_date + ${TIGHT}),
            abs(o.end_date - m.end_date) <= ${TIGHT}, ${BRIEF_BOTH}, m.end_date
     from char_corp_history m
     join char_corp_history o on o.corporation_id = m.corporation_id and o.character_id != m.character_id
       and o.end_date between m.end_date - ${WINDOW} and m.end_date + ${WINDOW}
     where m.character_id in (${mains}) and m.end_date is not null and m.corporation_id > ${NPC_CORP_MAX_ID} ${restrict}`,
    ...args,
    ...args,
  );
  const byMain = new Map<number, Map<number, Map<number, SyncEvent>>>();
  /** The window each event's crowd was counted in, so it can be folded by player afterwards. */
  const crowdWindow = new Map<SyncEvent, string>();
  for (const r of rows) {
    let byOther = byMain.get(r.main);
    if (!byOther) {
      byOther = new Map();
      byMain.set(r.main, byOther);
    }
    let evs = byOther.get(r.other);
    if (!evs) {
      evs = new Map();
      byOther.set(r.other, evs);
    }
    const e = evs.get(r.rid) ?? {
      corpId: r.corp,
      join: false,
      leave: false,
      crowd: Number.POSITIVE_INFINITY,
      npc: false,
    };
    if (r.kind === "j") {
      e.join = true;
      e.joinAt = r.at;
      e.joinTight = Boolean(e.joinTight) || Boolean(r.tight);
    } else {
      e.leave = true;
      e.leaveAt = r.at;
      e.leaveTight = Boolean(e.leaveTight) || Boolean(r.tight);
    }
    e.brief = Boolean(r.brief);
    // A move within minutes is measured against who else moved within those minutes: in a big corp
    // dozens join over two days, but two characters accepted in the same minute stand out.
    const crowd = r.tight ? r.tcrowd : r.crowd;
    if (crowd < e.crowd) {
      e.crowd = crowd;
      crowdWindow.set(e, `${r.corp}:${r.kind}:${r.at}:${r.tight ? TIGHT : WINDOW}`);
    }
    evs.set(r.rid, e);
  }
  foldCrowds(crowdWindow);
  return new Map(
    [...byMain].map(([main, byOther]) => [main, new Map([...byOther].map(([k, v]) => [k, [...v.values()]]))]),
  );
}

/**
 * Counts each event's crowd in players instead of characters: a numbered set rolled the same day
 * moving along counts once (see {@link crowdPlayers}). Only crowds of three to
 * {@link CROWD_FOLD_MAX}: a pair needs no folding, a big intake is many players anyway.
 */
function foldCrowds(windows: Map<SyncEvent, string>): void {
  const keys = new Set<string>();
  for (const [e, key] of windows) if (e.crowd >= 3 && e.crowd <= CROWD_FOLD_MAX) keys.add(key);
  if (keys.size === 0) return;
  const crowds = new Map<string, number[]>();
  for (const key of keys) {
    const [corp, kind, at, win] = key.split(":");
    const col = kind === "j" ? "start_date" : "end_date";
    crowds.set(
      key,
      all<{ id: number }>(
        `select distinct character_id id from char_corp_history
         where corporation_id = ? and ${col} between ? and ?`,
        Number(corp),
        Number(at) - Number(win),
        Number(at) + Number(win),
      ).map((r) => r.id),
    );
  }
  const ids = [...new Set([...crowds.values()].flat())];
  const members = new Map<number, CrowdMember>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    for (const r of all<CrowdMember>(
      `select id, name, birthday from characters where id in (${list(chunk)})`,
      ...chunk,
    ))
      members.set(r.id, r);
  }
  const players = new Map<string, number>();
  for (const [key, crowd] of crowds)
    players.set(key, crowdPlayers(crowd.map((id) => members.get(id) ?? { id, name: null, birthday: null })));
  for (const [e, key] of windows) {
    const p = players.get(key);
    if (p === undefined || p >= e.crowd) continue;
    e.batched = e.crowd - Math.max(2, p);
    e.crowd = Math.max(2, p);
  }
}

/** Shared kills from the co-pilot table (pairs stored with char_a < char_b). */
export function sharedKills(mainId: number, others: number[] | null, limit = 60): Map<number, number> {
  const restrict = others ? `and other in (${list(others)})` : "";
  return new Map(
    all<{ other: number; n: number }>(
      `select * from (
         select char_b other, shared_kills n from copilot_pairs where char_a = ?
         union all select char_a, shared_kills from copilot_pairs where char_b = ?
       ) where 1 ${restrict} order by n desc limit ?`,
      mainId,
      mainId,
      ...(others ?? []),
      limit,
    ).map((r) => [r.other, r.n]),
  );
}

export interface SharedKills {
  n: number;
  /** Of those, kills with at most 5 attackers. */
  small: number;
  /** Kills with 6–15 attackers. */
  mid: number;
}

/**
 * Kills the main shares with other attackers, split by gang size. Read from the participants (not
 * the co-pilot table) because a corp fleet and a two-man gang mean very different things.
 */
export function sharedKillsByGang(
  mainId: number,
  others: number[] | null,
  limit = 60,
): Map<number, SharedKills> {
  const restrict = others ? `and o.character_id in (${list(others)})` : "";
  return new Map(
    all<{ other: number } & SharedKills>(
      `select o.character_id other, count(distinct k.id) n,
              count(distinct case when k.attacker_count <= 5 then k.id end) small,
              count(distinct case when k.attacker_count between 6 and 15 then k.id end) mid
       from killmail_participants m
       join killmail_participants o on o.killmail_id = m.killmail_id and o.is_victim = 0
         and o.character_id is not null and o.character_id != m.character_id
       join killmails k on k.id = m.killmail_id
       where m.character_id = ? and m.is_victim = 0 ${restrict}
       group by o.character_id order by n desc limit ?`,
      mainId,
      ...(others ?? []),
      limit,
    ).map(({ other, ...s }) => [other, s]),
  );
}

/**
 * Small player corps (1–25 members per ESI) the main shared with others, with the time they were
 * members at once and whether one of the two is the corp's CEO or creator.
 */
function sharedCorps(mainId: number, others: number[] | null): Map<number, SharedCorp[]> {
  const restrict = others ? `and o.character_id in (${list(others)})` : "";
  const out = new Map<number, SharedCorp[]>();
  for (const r of all<{
    other: number;
    corpId: number;
    corpName: string | null;
    members: number;
    overlap: number;
    role: SharedCorp["role"];
  }>(
    `select o.character_id other, c.id corpId, c.name corpName, c.member_count_esi members,
            sum(max(0, min(coalesce(m.end_date, unixepoch()), coalesce(o.end_date, unixepoch()))
                       - max(m.start_date, o.start_date))) overlap,
            case when c.ceo_id in (m.character_id, o.character_id) then 'ceo'
                 when c.creator_id in (m.character_id, o.character_id) then 'creator' end role
     from char_corp_history m
     join corporations c on c.id = m.corporation_id and c.is_npc = 0
       and c.member_count_esi between 1 and ${SMALL_CORP}
     join char_corp_history o on o.corporation_id = m.corporation_id and o.character_id != m.character_id
       and o.is_deleted = 0
       and o.start_date < coalesce(m.end_date, unixepoch()) and coalesce(o.end_date, unixepoch()) > m.start_date
     where m.character_id = ? and m.is_deleted = 0 ${restrict}
     group by o.character_id, c.id
     limit 2000`,
    mainId,
    ...(others ?? []),
  )) {
    const arr = out.get(r.other) ?? [];
    arr.push({
      corpId: r.corpId,
      corpName: r.corpName,
      members: r.members,
      overlapDays: r.overlap / DAY,
      role: r.role,
    });
    out.set(r.other, arr);
  }
  return out;
}

/** Corp stints per character, for the separate-careers check. */
function careers(ids: number[]): Map<number, CareerStint[]> {
  const out = new Map<number, CareerStint[]>();
  for (const r of all<{ id: number; corp: number; start: number; end: number | null }>(
    `select character_id id, corporation_id corp, start_date start, end_date "end"
     from char_corp_history where character_id in (${list(ids)})`,
    ...ids,
  )) {
    const arr = out.get(r.id) ?? [];
    arr.push({ corporationId: r.corp, start: r.start, end: r.end });
    out.set(r.id, arr);
  }
  return out;
}

const nowSec = () => Math.floor(Date.now() / 1000);

/** How far back the main's killmails are read for {@link nearby}. */
const NEARBY_KILLMAILS = 2000;

/**
 * Occasions (system, half hour) on which another character shows up on a different small-gang
 * killmail (≤ 15 attackers) in the same system within 30 minutes of the main, on the same side
 * (both attackers or both victims). Killmails the two share are left to the "fly together" signal.
 */
function nearby(mainId: number, others: number[] | null, limit = 40): Map<number, number> {
  const params: Record<string, number> = { id: mainId };
  for (const [i, o] of (others ?? []).entries()) params[`o${i}`] = o;
  const restrict = others?.length
    ? `and o.character_id in (${others.map((_, i) => `@o${i}`).join(",")})`
    : others
      ? "and 0"
      : "";
  return new Map(
    all<{ other: number; n: number }>(
      `select o.character_id other, count(distinct k2.solar_system_id || ':' || (k2.time / 1800)) n
       from (select killmail_id, is_victim from killmail_participants
             where character_id = @id order by time desc limit ${NEARBY_KILLMAILS}) m
       join killmails k1 on k1.id = m.killmail_id and k1.attacker_count <= 15
       join killmails k2 on k2.solar_system_id = k1.solar_system_id
         and k2.time between k1.time - 1800 and k1.time + 1800 and k2.id != k1.id and k2.attacker_count <= 15
       join killmail_participants o on o.killmail_id = k2.id and o.character_id is not null
         and o.character_id != @id and o.is_victim = m.is_victim
       where not exists (select 1 from killmail_participants x where x.killmail_id = k2.id and x.character_id = @id)
         ${restrict}
       group by o.character_id order by n desc limit ${limit}`,
      params,
    ).map((r) => [r.other, r.n]),
  );
}

function features(
  a: Profile,
  b: Profile,
  sync: SyncEvent[] | undefined,
  shared: SharedKills | number | undefined,
  corps?: SharedCorp[],
  near?: number,
  career?: AltFeatures["career"],
  common?: ReadonlySet<string>,
): AltFeatures {
  const s = typeof shared === "number" ? { n: shared } : shared;
  return {
    nameA: a.name ?? "",
    nameB: b.name ?? "",
    syncEvents: sync ?? [],
    birthdayDeltaDays: a.birthday && b.birthday ? Math.abs(a.birthday - b.birthday) / DAY : null,
    sameFirstCorp: a.firstCorp !== null && a.firstCorp === b.firstCorp,
    sharedKills: s?.n ?? 0,
    sharedGangs: s && "small" in s ? { small: s.small, mid: s.mid } : undefined,
    killmailsA: a.killmails,
    killmailsB: b.killmailsKnown ? b.killmails : null,
    hoursA: a.hours,
    hoursB: b.hours,
    sharedCorps: corps,
    nearby: near,
    career,
    idA: a.id,
    idB: b.id,
    sameCorp: a.corpId !== null && a.corpId === b.corpId && a.corpId > NPC_CORP_MAX_ID,
    commonNameParts: common,
  };
}

export interface AltCandidate extends AltScore {
  id: number;
  name: string | null;
  corpId: number | null;
  corpName: string | null;
  biomassed: boolean;
  birthday: number | null;
}

/** A name part carried by at least this many characters is common: sharing it says nothing. */
const COMMON_PART = 10;

/** The parts of these names that are common in the database ("alexander", "skywalker"). */
function commonNameParts(names: (string | null)[]): Set<string> {
  const parts = new Set<string>();
  for (const n of names)
    if (n) for (const t of nameParts(n)) if (t.length >= 3 && !/^\d+$/.test(t)) parts.add(t);
  const out = new Set<string>();
  for (const t of parts) {
    const [r] = all<{ n: number }>(
      `select count(*) n from (select 1 from search_index where search_index match ? and kind = 'character' limit ${COMMON_PART})`,
      `"${t.replace(/"/g, "")}"`,
    );
    if ((r?.n ?? 0) >= COMMON_PART) out.add(t);
  }
  return out;
}

/** FTS prefix term for one name part. */
const term = (t: string) => `"${t.replace(/"/g, "")}"*`;

/**
 * Characters whose names may belong to the same player, for {@link nameSimilarity} to judge: the
 * same parts in any order ("Py Te", "Te Py", "Py Te 2"), the parts run together ("PyTe"), each
 * distinctive part ("Quorks" → "Quorks Alt", "Quorks Tadaruwa") and the neighbours of a number
 * ("689006" → "6890…", "Miner 07" → "Miner …").
 */
function nameLookalikes(id: number, name: string | null): number[] {
  if (!name || isPlaceholderName(name)) return [];
  const parts = name
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 6);
  if (parts.length === 0) return [];
  const queries = new Set<string>([parts.map(term).join(" ")]);
  const words = parts.filter((t) => !/^\d+$/.test(t) && !/^[ivx]+$/i.test(t));
  if (words.length && words.length < parts.length) queries.add(words.map(term).join(" "));
  if (parts.length > 1 && parts.join("").length >= 4) queries.add(term(parts.join("")));
  // Short names with another last letter ("Py Te" → "Py Ta", "Py To"): each part on its own, and a
  // short single name without its last letter ("Quor" → "Quo…").
  if (parts.join("").length < 8) {
    if (parts.length > 1) for (const t of parts) queries.add(`"${t.replace(/"/g, "")}"`);
    else if ((parts[0] as string).length >= 4) queries.add(term((parts[0] as string).slice(0, -1)));
  }
  // Another first letter ("Calteriana" → "Galteriana", "Halteriana"): the index only matches from
  // the front, so each initial is asked for as an exact word. Long parts only, as in initialSwap.
  const long = parts.filter((t) => t.length - 1 >= INITIAL_REST_MIN && !/\d/.test(t)).slice(0, 2);
  for (const t of long) {
    const rest = t.slice(1).toLowerCase();
    for (const c of "abcdefghijklmnopqrstuvwxyz")
      if (c !== t[0]?.toLowerCase())
        queries.add(parts.map((p) => (p === t ? `"${c}${rest.replace(/"/g, "")}"` : term(p))).join(" "));
  }
  for (const t of parts) {
    if (t.length >= 4 && !/\d/.test(t)) queries.add(term(t));
    const m = t.match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const [, head = "", digits = ""] = m;
    // Same number range: drop the last one or two digits ("689006" → "68900", "6890").
    for (const cut of [1, 2])
      if (t.length - cut >= 3 && digits.length > cut) queries.add(term(t.slice(0, -cut)));
    if (head.length >= 3) queries.add(term(head));
  }
  const out = new Set<number>();
  for (const q of queries)
    for (const r of all<{ id: number }>(
      `select rowid id from search_index where search_index match ? and kind = 'character' limit 60`,
      q,
    ))
      if (r.id !== id) out.add(r.id);
  return [...out];
}

/** Ranked possible alts of a character with a per-signal explanation. */
export async function getAltCandidates(id: number, limit = 30): Promise<AltCandidate[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`character:${id}`, `alts:${id}`);
  return altCandidates(id, limit);
}

/** {@link getAltCandidates} without the cache. */
export function altCandidates(id: number, limit = 30): AltCandidate[] {
  const main = loadProfiles([id]).get(id);
  if (!main) return [];

  const sync = syncEvents(id, null);
  const shared = sharedKillsByGang(id, null, 40);
  const corps = sharedCorps(id, null);
  const near = nearby(id, null);
  const created: number[] = [];

  // Created within ±2 days and shared at least one player corp at some point.
  if (main.birthday)
    for (const r of all<{ id: number }>(
      `select c.id from characters c where c.birthday between ? and ? and c.id != ?
         and exists (select 1 from char_corp_history h where h.character_id = c.id and h.corporation_id > ${NPC_CORP_MAX_ID}
                     and h.corporation_id in (select corporation_id from char_corp_history where character_id = ?))
       limit 200`,
      main.birthday - 2 * DAY,
      main.birthday + 2 * DAY,
      id,
      id,
    ))
      created.push(r.id);

  // The cap on candidates keeps the strongest sources first: look-alike names, small corps, shared
  // kills, the same place and the creation date. Corp moves come last, strongest first: a big
  // corp's intake can bring hundreds of characters that would otherwise crowd the others out.
  const moved = [...sync]
    .map(([cid, evs]) => ({ cid, w: evs.reduce((s, e) => s + 1 / Math.max(2, e.crowd), 0) }))
    .sort((a, b) => b.w - a.w)
    .map((x) => x.cid);
  const names = nameLookalikes(id, main.name);
  const ids = [
    ...new Set([...names, ...corps.keys(), ...shared.keys(), ...near.keys(), ...created, ...moved]),
  ].slice(0, 600);
  const profiles = loadProfiles(ids);
  // Shared kills and "same place" for every candidate, not just the main's top 40: a candidate found
  // through its name or corp history must not lose the kills it shares, and A→B and B→A agree.
  const sharedAll = new Map([...shared, ...sharedKillsByGang(id, ids, ids.length)]);
  const nearAll = new Map([...near, ...nearby(id, ids, ids.length)]);
  const stints = careers([id, ...ids]);
  // A shared name part is always one of the main's, so the main's parts are all that need counting.
  const common = commonNameParts([main.name]);
  const now = nowSec();
  const out: AltCandidate[] = [];
  for (const cid of ids) {
    const p = profiles.get(cid);
    if (!p?.name) continue;
    const career = careerOverlap(stints.get(id) ?? [], stints.get(cid) ?? [], now);
    const s = scoreAlt(
      features(main, p, sync.get(cid), sharedAll.get(cid), corps.get(cid), nearAll.get(cid), career, common),
    );
    if (s.score < ALT_MIN_SCORE) continue;
    out.push({
      ...s,
      id: cid,
      name: p.name,
      corpId: p.corpId,
      corpName: p.corpName,
      biomassed: p.biomassed,
      birthday: p.birthday,
    });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** A character listed as a possible alt of one of the main's own candidates, not of the main. */
export interface LinkedAlt {
  id: number;
  name: string | null;
  corpId: number | null;
  corpName: string | null;
  biomassed: boolean;
  birthday: number | null;
  /** The main's candidates it is listed for, with both scores along the way. */
  via: { id: number; name: string | null; toMain: number; toLinked: number }[];
  /** Score of the direct pair, below {@link ALT_MIN_SCORE} (otherwise it would be a candidate). */
  direct: number;
}

/** How many of the main's candidates are followed one step further. */
const CHAIN_FROM = 10;
const CHAIN_MAX = 15;

/**
 * Possible alts one step further: characters listed for the main's own candidates, but not for the
 * main. Alts of one player form such chains ("Quorks" → "Py Te" → "Valerius Dominicus"); so do the
 * friends of an alt, which is why they get no score of their own and are shown apart, with the
 * links they hang on. More than one path, and stronger links, rank first.
 */
export async function getLinkedAlts(id: number): Promise<LinkedAlt[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`character:${id}`, `alts:${id}`);

  const direct = await getAltCandidates(id);
  const listed = new Set([id, ...direct.map((c) => c.id)]);
  const found = new Map<number, Omit<LinkedAlt, "direct">>();
  for (const b of direct.slice(0, CHAIN_FROM))
    for (const c of await getAltCandidates(b.id)) {
      if (listed.has(c.id)) continue;
      const entry = found.get(c.id) ?? {
        id: c.id,
        name: c.name,
        corpId: c.corpId,
        corpName: c.corpName,
        biomassed: c.biomassed,
        birthday: c.birthday,
        via: [],
      };
      entry.via.push({ id: b.id, name: b.name, toMain: b.score, toLinked: c.score });
      found.set(c.id, entry);
    }
  const strength = (x: Omit<LinkedAlt, "direct">) =>
    Math.max(...x.via.map((v) => Math.min(v.toMain, v.toLinked)));
  return [...found.values()]
    .sort((a, b) => b.via.length - a.via.length || strength(b) - strength(a))
    .slice(0, CHAIN_MAX)
    .map((x) => ({
      ...x,
      via: x.via.sort((a, b) => Math.min(b.toMain, b.toLinked) - Math.min(a.toMain, a.toLinked)),
      direct: scorePairs([id, x.id])[0]?.score ?? 0,
    }));
}

export interface PairScore extends AltScore {
  a: number;
  b: number;
}

/** All pairwise scores for a small set of characters (compare page). */
export function scorePairs(ids: number[]): PairScore[] {
  const profiles = loadProfiles(ids);
  const stints = careers(ids);
  const common = commonNameParts([...profiles.values()].map((p) => p.name));
  const now = nowSec();
  const out: PairScore[] = [];
  for (let i = 0; i < ids.length; i++) {
    const a = profiles.get(ids[i] as number);
    if (!a) continue;
    const others = ids.slice(i + 1);
    const sync = syncEvents(a.id, others);
    const shared = sharedKillsByGang(a.id, others);
    const corps = sharedCorps(a.id, others);
    const near = nearby(a.id, others);
    for (const bid of others) {
      const b = profiles.get(bid);
      if (!b) continue;
      out.push({
        a: a.id,
        b: b.id,
        ...scoreAlt(
          features(
            a,
            b,
            sync.get(bid),
            shared.get(bid),
            corps.get(bid),
            near.get(bid),
            careerOverlap(stints.get(a.id) ?? [], stints.get(b.id) ?? [], now),
            common,
          ),
        ),
      });
    }
  }
  return out;
}

export interface AltCluster {
  members: { id: number; name: string | null }[];
  /** Strongest link inside the cluster. */
  topScore: number;
  edges: { a: number; b: number; score: number; reasons: string[] }[];
}

/**
 * Groups of current members that look like one player: connected components of pairs scoring
 * ≥ threshold. Limited to the 300 most recently joined tracked members.
 */
export async function getCorpAltClusters(
  corpId: number,
  threshold = 40,
): Promise<{ analysed: number; clusters: AltCluster[] }> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`corporation:${corpId}`);

  const ids = all<{ id: number }>(
    `select id from characters where corporation_id = ? and is_biomassed = 0 and name is not null
     order by last_employment_change desc limit 300`,
    corpId,
  ).map((r) => r.id);
  if (ids.length < 2) return { analysed: ids.length, clusters: [] };

  const profiles = loadProfiles(ids);
  const shared = new Map<string, number>();
  for (const r of all<{ a: number; b: number; n: number }>(
    `select char_a a, char_b b, shared_kills n from copilot_pairs where char_a in (${list(ids)}) and char_b in (${list(ids)})`,
    ...ids,
    ...ids,
  ))
    shared.set(`${r.a}:${r.b}`, r.n);

  const syncAll = syncEventsMany(ids, ids);
  const common = commonNameParts([...profiles.values()].map((p) => p.name));
  const edges: AltCluster["edges"] = [];
  for (let i = 0; i < ids.length; i++) {
    const a = profiles.get(ids[i] as number);
    if (!a) continue;
    const others = ids.slice(i + 1);
    const sync = syncAll.get(a.id) ?? new Map<number, SyncEvent[]>();
    for (const bid of others) {
      const b = profiles.get(bid);
      if (!b) continue;
      const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
      // Cheap pre-filter: skip pairs without any relational signal.
      const s = sync.get(bid);
      const k = shared.get(key);
      const close = a.birthday && b.birthday && Math.abs(a.birthday - b.birthday) < 3 * DAY;
      if (!s && !k && !close && !(a.name && b.name && nameSimilarity(a.name, b.name, common).reason))
        continue;
      const r = scoreAlt(features(a, b, s, k, undefined, undefined, undefined, common));
      if (r.score >= threshold)
        edges.push({ a: a.id, b: b.id, score: r.score, reasons: r.signals.map((x) => x.label) });
    }
  }

  // Union-find over strong edges.
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    const p = parent.get(x) ?? x;
    if (p === x) return x;
    const r = find(p);
    parent.set(x, r);
    return r;
  };
  for (const e of edges) parent.set(find(e.a), find(e.b));
  const groups = new Map<number, Set<number>>();
  for (const e of edges)
    for (const x of [e.a, e.b]) {
      const root = find(x);
      if (!groups.has(root)) groups.set(root, new Set());
      groups.get(root)?.add(x);
    }

  const clusters: AltCluster[] = [...groups.values()].map((set) => {
    const inside = edges.filter((e) => set.has(e.a) && set.has(e.b));
    return {
      members: [...set].map((m) => ({ id: m, name: profiles.get(m)?.name ?? null })),
      topScore: Math.max(...inside.map((e) => e.score)),
      edges: inside.sort((x, y) => y.score - x.score),
    };
  });
  return {
    analysed: ids.length,
    clusters: clusters.sort((x, y) => y.members.length - x.members.length || y.topScore - x.topScore),
  };
}
