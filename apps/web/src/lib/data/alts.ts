import "server-only";
import {
  ALT_MIN_SCORE,
  type AltFeatures,
  type AltScore,
  nameSimilarity,
  type SyncEvent,
  scoreAlt,
} from "@evetrace/analysis";
import { NPC_CORP_MAX_ID } from "@evetrace/shared";
import { cacheLife, cacheTag } from "next/cache";
import { all, ftsQuery } from "./db";

const WINDOW = 48 * 3600;
const DAY = 86_400;
const SMALL_CORP = 5;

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
  }>(
    `select m.character_id main, o.character_id other, m.corporation_id corp, m.record_id rid, 'j' kind,
            (select count(distinct x.character_id) from char_corp_history x
              where x.corporation_id = m.corporation_id and x.start_date between m.start_date - ${WINDOW} and m.start_date + ${WINDOW}) crowd
     from char_corp_history m
     join char_corp_history o on o.corporation_id = m.corporation_id and o.character_id != m.character_id
       and o.start_date between m.start_date - ${WINDOW} and m.start_date + ${WINDOW}
     where m.character_id in (${mains}) and m.corporation_id > ${NPC_CORP_MAX_ID} ${restrict}
     union all
     select m.character_id, o.character_id, m.corporation_id, m.record_id, 'l',
            (select count(distinct x.character_id) from char_corp_history x
              where x.corporation_id = m.corporation_id and x.end_date between m.end_date - ${WINDOW} and m.end_date + ${WINDOW})
     from char_corp_history m
     join char_corp_history o on o.corporation_id = m.corporation_id and o.character_id != m.character_id
       and o.end_date between m.end_date - ${WINDOW} and m.end_date + ${WINDOW}
     where m.character_id in (${mains}) and m.end_date is not null and m.corporation_id > ${NPC_CORP_MAX_ID} ${restrict}`,
    ...args,
    ...args,
  );
  const byMain = new Map<number, Map<number, Map<number, SyncEvent>>>();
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
    if (r.kind === "j") e.join = true;
    else e.leave = true;
    e.crowd = Math.min(e.crowd, r.crowd);
    evs.set(r.rid, e);
  }
  return new Map(
    [...byMain].map(([main, byOther]) => [main, new Map([...byOther].map(([k, v]) => [k, [...v.values()]]))]),
  );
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

type CorpLink = NonNullable<AltFeatures["corpLink"]>;

/** Small corps where one of the two is CEO/creator and the other was a member. */
const MEMBERS = "coalesce(member_count_esi, member_count_tracked)";
const SMALL = `is_npc = 0 and ${MEMBERS} <= ${SMALL_CORP}`;

function corpLinks(mainId: number): Map<number, CorpLink> {
  const out = new Map<number, CorpLink>();
  const rows = all<{
    other: number;
    corpId: number;
    corpName: string | null;
    role: "ceo" | "creator";
    members: number;
  }>(
    `-- main leads/founded a small corp: everyone who was ever in it
     select h.character_id other, c.id corpId, c.name corpName, c.role, c.members
     from (select id, name, 'ceo' role, ${MEMBERS} members from corporations where ceo_id = @id and ${SMALL}
           union all
           select id, name, 'creator', ${MEMBERS} from corporations where creator_id = @id and coalesce(ceo_id, 0) != @id and ${SMALL}) c
     join char_corp_history h on h.corporation_id = c.id
     where h.character_id != @id
     union all
     -- main was in a small corp led/founded by someone else
     select case when c.ceo_id != @id then c.ceo_id else c.creator_id end, c.id, c.name,
            case when c.ceo_id != @id then 'ceo' else 'creator' end, ${MEMBERS}
     from char_corp_history h join corporations c on c.id = h.corporation_id
     where h.character_id = @id and ${SMALL} and (c.ceo_id != @id or c.creator_id != @id)`,
    { id: mainId },
  );
  for (const r of rows) if (r.other && r.other !== mainId && !out.has(r.other)) out.set(r.other, r);
  return out;
}

function features(
  a: Profile,
  b: Profile,
  sync: SyncEvent[] | undefined,
  shared: SharedKills | number | undefined,
  link: CorpLink | undefined,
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
    corpLink: link ?? null,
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

/** Ranked possible alts of a character with a per-signal explanation. */
export async function getAltCandidates(id: number, limit = 30): Promise<AltCandidate[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`character:${id}`, `alts:${id}`);

  const main = loadProfiles([id]).get(id);
  if (!main) return [];

  const sync = syncEvents(id, null);
  const shared = sharedKillsByGang(id, null, 40);
  const links = corpLinks(id);
  const cands = new Set<number>([...sync.keys(), ...shared.keys(), ...links.keys()]);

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
      cands.add(r.id);

  // Name look-alikes ("Name 2", "Name Alt", shared distinctive word).
  for (const token of (main.name ?? "")
    .split(/\s+/)
    .filter((t) => t.length >= 4)
    .slice(0, 3)) {
    const q = ftsQuery(token);
    if (!q) continue;
    for (const r of all<{ id: number }>(
      `select rowid id from search_index where search_index match ? and kind = 'character' limit 40`,
      q,
    ))
      if (r.id !== id) cands.add(r.id);
  }

  const ids = [...cands].slice(0, 600);
  const profiles = loadProfiles(ids);
  const out: AltCandidate[] = [];
  for (const cid of ids) {
    const p = profiles.get(cid);
    if (!p?.name) continue;
    const s = scoreAlt(features(main, p, sync.get(cid), shared.get(cid), links.get(cid)));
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

export interface PairScore extends AltScore {
  a: number;
  b: number;
}

/** All pairwise scores for a small set of characters (compare page). */
export function scorePairs(ids: number[]): PairScore[] {
  const profiles = loadProfiles(ids);
  const out: PairScore[] = [];
  for (let i = 0; i < ids.length; i++) {
    const a = profiles.get(ids[i] as number);
    if (!a) continue;
    const others = ids.slice(i + 1);
    const sync = syncEvents(a.id, others);
    const shared = sharedKillsByGang(a.id, others);
    const links = corpLinks(a.id);
    for (const bid of others) {
      const b = profiles.get(bid);
      if (!b) continue;
      out.push({
        a: a.id,
        b: b.id,
        ...scoreAlt(features(a, b, sync.get(bid), shared.get(bid), links.get(bid))),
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
      if (!s && !k && !close && !(a.name && b.name && nameSimilarity(a.name, b.name).reason)) continue;
      const r = scoreAlt(features(a, b, s, k, undefined));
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
