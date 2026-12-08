import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { loadProfiles, type PairScore, scorePairs } from "./alts";
import { all } from "./db";
import { type CharacterTimeline, getCharacterTimeline } from "./timeline";

export const COMPARE_MAX = 4;

export interface CompareChar {
  id: number;
  name: string | null;
  corpId: number | null;
  corpName: string | null;
  allianceId: number | null;
  allianceName: string | null;
  birthday: number | null;
  sec: number | null;
  biomassed: boolean;
  /** Killmail involvements per UTC hour. */
  hours: number[];
  killmails: number;
  timeline: CharacterTimeline;
}

export interface SharedCorp {
  id: number;
  name: string | null;
  ticker: string | null;
  /** How many of the compared characters were ever in it. */
  members: number;
  /** Seconds two or more of them were in it at the same time. */
  overlap: number;
  stints: { charId: number; start: number; end: number | null }[];
}

export interface SharedKill {
  id: number;
  time: number;
  system: string | null;
  security: number | null;
  value: number;
  victimId: number | null;
  victimName: string | null;
  ship: string | null;
  /** Compared characters on the mail; `victim` marks the one who lost the ship. */
  who: { charId: number; victim: boolean }[];
}

export interface CompareData {
  chars: CompareChar[];
  pairs: PairScore[];
  sharedCorps: SharedCorp[];
  sharedKills: SharedKill[];
  /** ids that were requested but are not in the database yet. */
  missing: number[];
}

const list = (ids: number[]) => ids.map(() => "?").join(",") || "null";

/** Parses `?ids=1,2,3` → unique plausible ids, capped. */
export function parseCompareIds(raw: string | string[] | undefined): number[] {
  const s = Array.isArray(raw) ? raw.join(",") : (raw ?? "");
  const ids = s
    .split(/[\s,]+/)
    .map((x) => Number(x))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  return [...new Set(ids)].slice(0, COMPARE_MAX);
}

/** Time two or more stints overlap (sweep over start/end points). */
function overlapSeconds(stints: { start: number; end: number | null }[], now: number): number {
  const pts = stints.flatMap((s) => [
    { t: s.start, d: 1 },
    { t: s.end ?? now, d: -1 },
  ]);
  pts.sort((a, b) => a.t - b.t || a.d - b.d);
  let depth = 0;
  let last = 0;
  let total = 0;
  for (const p of pts) {
    if (depth >= 2) total += p.t - last;
    depth += p.d;
    last = p.t;
  }
  return total;
}

export async function getCompare(ids: number[]): Promise<CompareData> {
  "use cache";
  cacheLife("minutes");
  cacheTag(...ids.map((id) => `character:${id}`));
  const now = Math.floor(Date.now() / 1000);

  const profiles = loadProfiles(ids);
  const found = ids.filter((id) => profiles.has(id));
  const extra = new Map(
    all<{ id: number; allianceId: number | null; allianceName: string | null; sec: number | null }>(
      `select c.id, c.alliance_id allianceId, a.name allianceName, c.security_status sec
       from characters c left join alliances a on a.id = c.alliance_id where c.id in (${list(found)})`,
      ...found,
    ).map((r) => [r.id, r]),
  );
  const timelines = await Promise.all(found.map((id) => getCharacterTimeline(id)));

  const chars: CompareChar[] = found.map((id, i) => {
    const p = profiles.get(id);
    const x = extra.get(id);
    return {
      id,
      name: p?.name ?? null,
      corpId: p?.corpId ?? null,
      corpName: p?.corpName ?? null,
      allianceId: x?.allianceId ?? null,
      allianceName: x?.allianceName ?? null,
      birthday: p?.birthday ?? null,
      sec: x?.sec ?? null,
      biomassed: p?.biomassed ?? false,
      hours: p?.hours ?? new Array(24).fill(0),
      killmails: p?.killmails ?? 0,
      timeline: timelines[i] as CharacterTimeline,
    };
  });

  // Player corps at least two of them have been in.
  const byCorp = new Map<number, SharedCorp>();
  for (const c of chars)
    for (const s of c.timeline.corps) {
      if (s.npc) continue;
      let e = byCorp.get(s.id);
      if (!e) {
        e = { id: s.id, name: s.name, ticker: s.ticker, members: 0, overlap: 0, stints: [] };
        byCorp.set(s.id, e);
      }
      e.stints.push({ charId: c.id, start: s.start, end: s.end });
    }
  const sharedCorps = [...byCorp.values()]
    .map((e) => ({
      ...e,
      members: new Set(e.stints.map((s) => s.charId)).size,
      overlap: overlapSeconds(e.stints, now),
    }))
    .filter((e) => e.members >= 2)
    .sort((a, b) => b.members - a.members || b.overlap - a.overlap);

  // Killmails with two or more of them on it (either side).
  const sharedKills: SharedKill[] = [];
  if (found.length >= 2) {
    const rows = all<{
      id: number;
      time: number;
      system: string | null;
      security: number | null;
      value: number;
      victimId: number | null;
      victimName: string | null;
      ship: string | null;
      who: string;
    }>(
      `select k.id, k.time, s.name system, s.security, k.total_value value,
              v.character_id victimId, vc.name victimName, t.name ship, x.who
       from (select killmail_id, group_concat(character_id || ':' || is_victim) who
             from killmail_participants where character_id in (${list(found)})
             group by killmail_id having count(distinct character_id) >= 2) x
       join killmails k on k.id = x.killmail_id
       left join sde_systems s on s.id = k.solar_system_id
       left join killmail_participants v on v.killmail_id = k.id and v.is_victim = 1
       left join characters vc on vc.id = v.character_id
       left join sde_types t on t.id = v.ship_type_id
       order by k.time desc limit 50`,
      ...found,
    );
    for (const r of rows)
      sharedKills.push({
        ...r,
        who: r.who.split(",").map((w) => {
          const [c, v] = w.split(":");
          return { charId: Number(c), victim: v === "1" };
        }),
      });
  }

  return {
    chars,
    pairs: found.length >= 2 ? scorePairs(found) : [],
    sharedCorps,
    sharedKills,
    missing: ids.filter((id) => !profiles.has(id)),
  };
}
