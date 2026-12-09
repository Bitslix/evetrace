import "server-only";
import { type Granularity, type MembershipPoint, membershipSeries } from "@evetrace/analysis";
import { DOOMHEIM_CORP_ID, isNpcCorp } from "@evetrace/shared";
import { cacheLife, cacheTag } from "next/cache";
import { all } from "./db";

const DAY = 86_400;
const nowSec = () => Math.floor(Date.now() / 1000);

export interface MembershipData {
  granularity: Granularity;
  points: MembershipPoint[];
  /** Official member counts recorded daily by the worker (YYYY-MM-DD → count). */
  snapshots: { t: number; members: number }[];
}

function snapshots(kind: "corporation" | "alliance", id: number) {
  return all<{ day: string; members: number }>(
    `select day, member_count members from member_snapshots where entity_type = ? and entity_id = ? order by day`,
    kind,
    id,
  ).map((r) => ({ t: Date.parse(`${r.day}T00:00:00Z`) / 1000, members: r.members }));
}

/**
 * Tracked members over time, rebuilt from employment histories (only characters the database
 * knows – the official count is shown alongside from daily snapshots).
 */
export async function getCorporationMembership(id: number, years: number | null): Promise<MembershipData> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`corporation:${id}`);
  const now = nowSec();
  if (!years) {
    const intervals = all<{ start: number; end: number | null }>(
      `select start_date start, end_date "end" from char_corp_history where corporation_id = ? limit 250000`,
      id,
    );
    return { ...membershipSeries(intervals, now), snapshots: snapshots("corporation", id) };
  }
  // A window only needs the stints still open when it starts: a big corp has hundreds of thousands
  // of older ones, which cost ~1.5 s to read from a cold disk on every page view.
  const from = now - years * 365 * DAY;
  const intervals = all<{ start: number; end: number | null }>(
    `select start_date start, end_date "end" from char_corp_history
     where corporation_id = ? and (end_date is null or end_date >= ?) limit 250000`,
    id,
    from,
  );
  const earliest = all<{ t: number | null }>(
    `select min(start_date) t from char_corp_history where corporation_id = ?`,
    id,
  )[0]?.t;
  return { ...membershipSeries(intervals, now, { from, earliest }), snapshots: snapshots("corporation", id) };
}

/** Member corporations over time from the corp ↔ alliance history. */
export async function getAllianceMembership(id: number, years: number | null): Promise<MembershipData> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`alliance:${id}`);
  const intervals = all<{ start: number; end: number | null }>(
    `select start_date start, end_date "end" from corp_alliance_history where alliance_id = ?`,
    id,
  );
  const now = nowSec();
  const series = membershipSeries(intervals, now, years ? { from: now - years * 365 * DAY } : {});
  return { ...series, snapshots: snapshots("alliance", id) };
}

export interface FlowNode {
  key: string;
  /** corporation id, or null for grouped buckets */
  id: number | null;
  name: string;
  count: number;
}

export interface FlowData {
  sources: FlowNode[];
  destinations: FlowNode[];
  joined: number;
  left: number;
  /** Median character age (days) when joining. */
  medianJoinAgeDays: number | null;
  /** Share of joiners coming straight from an NPC corp (new players, returning or "fresh" alts). */
  fromNpcShare: number | null;
}

const TOP = 7;

function group(
  rows: { corp: number | null; name: string | null }[],
  side: "source" | "destination",
): FlowNode[] {
  const counts = new Map<string, FlowNode>();
  const bump = (key: string, id: number | null, name: string) => {
    const n = counts.get(key) ?? { key, id, name, count: 0 };
    n.count++;
    counts.set(key, n);
  };
  for (const r of rows) {
    if (r.corp === null) bump("unknown", null, side === "source" ? "Unknown" : "Still unknown");
    else if (r.corp === DOOMHEIM_CORP_ID) bump("doomheim", null, "Biomassed");
    else if (isNpcCorp(r.corp)) bump("npc", null, "NPC corporations");
    else bump(`c${r.corp}`, r.corp, r.name ?? `#${r.corp}`);
  }
  const all = [...counts.values()].sort((a, b) => b.count - a.count);
  const named = all.filter((n) => n.id !== null);
  const buckets = all.filter((n) => n.id === null);
  const top = named.slice(0, TOP);
  const rest = named.slice(TOP).reduce((s, n) => s + n.count, 0);
  const out = [...top, ...buckets];
  if (rest > 0) out.push({ key: "other", id: null, name: "Other corporations", count: rest });
  return out.sort((a, b) => b.count - a.count);
}

/** Where members came from before joining and where they went after leaving. */
export async function getCorporationFlows(id: number, days: number | null): Promise<FlowData> {
  "use cache";
  // All-time flows of a big NPC corp touch tens of thousands of stints and barely change.
  if (days) cacheLife("minutes");
  else cacheLife("hours");
  cacheTag(`corporation:${id}`);
  const since = days ? nowSec() - days * DAY : 0;

  const rows = all<{
    start: number;
    end: number | null;
    prev: number | null;
    prev_name: string | null;
    next: number | null;
    next_name: string | null;
    birthday: number | null;
  }>(
    // prev/next per stint via the neighbouring record ids (index lookups per row), not a window over
    // every member's whole history: 35 → 5 ms for a 750-stint corp, 280 → 1 ms for a year of an NPC corp.
    `select h.start_date start, h.end_date "end", pv.corporation_id prev, p.name prev_name,
            nx.corporation_id next, n.name next_name, c.birthday
     from char_corp_history h
     left join char_corp_history pv on pv.record_id = (
       select max(y.record_id) from char_corp_history y
       where y.character_id = h.character_id and y.record_id < h.record_id)
     left join char_corp_history nx on nx.record_id = (
       select min(y.record_id) from char_corp_history y
       where y.character_id = h.character_id and y.record_id > h.record_id)
     left join corporations p on p.id = pv.corporation_id
     left join corporations n on n.id = nx.corporation_id
     left join characters c on c.id = h.character_id
     where h.corporation_id = ? and (h.start_date >= ? or h.end_date >= ?)
     limit 200000`,
    id,
    since,
    since,
  );

  const joins = rows.filter((r) => r.start >= since);
  const leaves = rows.filter((r) => r.end !== null && r.end >= since);
  const ages = joins
    .filter((r) => r.birthday)
    .map((r) => (r.start - (r.birthday as number)) / DAY)
    .sort((a, b) => a - b);
  const fromNpc = joins.filter((r) => r.prev !== null && isNpcCorp(r.prev)).length;

  return {
    sources: group(
      joins.map((r) => ({ corp: r.prev, name: r.prev_name })),
      "source",
    ),
    destinations: group(
      leaves.map((r) => ({ corp: r.next, name: r.next_name })),
      "destination",
    ),
    joined: joins.length,
    left: leaves.length,
    medianJoinAgeDays: ages.length ? Math.round(ages[Math.floor(ages.length / 2)] as number) : null,
    fromNpcShare: joins.length ? fromNpc / joins.length : null,
  };
}

export type CorpTimelineEvent =
  | { t: number; type: "founded" }
  | { t: number; type: "alliance_join" | "alliance_leave"; allianceId: number; name: string | null }
  | {
      t: number;
      type: "mass_exodus" | "mass_join";
      otherCorpId: number;
      otherName: string | null;
      count: number;
      end: number;
    }
  | {
      t: number;
      type: "change";
      field: string;
      oldValue: string | null;
      newValue: string | null;
      oldName: string | null;
      newName: string | null;
    };

/** Everything notable that happened to a corporation, newest first. */
export async function getCorporationEvents(id: number): Promise<CorpTimelineEvent[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`corporation:${id}`);
  const out: CorpTimelineEvent[] = [];

  const founded = all<{ t: number | null }>(`select date_founded t from corporations where id = ?`, id)[0]?.t;
  if (founded) out.push({ t: founded, type: "founded" });

  for (const a of all<{ alliance_id: number; name: string | null; start: number; end: number | null }>(
    `select h.alliance_id, a.name, h.start_date start, h.end_date "end"
     from corp_alliance_history h left join alliances a on a.id = h.alliance_id
     where h.corporation_id = ? and h.alliance_id is not null`,
    id,
  )) {
    out.push({ t: a.start, type: "alliance_join", allianceId: a.alliance_id, name: a.name });
    if (a.end) out.push({ t: a.end, type: "alliance_leave", allianceId: a.alliance_id, name: a.name });
  }

  for (const e of all<{
    t: number;
    type: "mass_exodus" | "mass_join";
    details: string;
    other_name: string | null;
  }>(
    `select e.occurred_at t, e.type, e.details_json details,
            (select name from corporations where id = json_extract(e.details_json, '$.otherCorpId')) other_name
     from corp_events e where e.corporation_id = ?`,
    id,
  )) {
    const d = JSON.parse(e.details) as { otherCorpId: number; count: number; end: number };
    out.push({
      t: e.t,
      type: e.type,
      otherCorpId: d.otherCorpId,
      otherName: e.other_name,
      count: d.count,
      end: d.end,
    });
  }

  for (const c of all<{
    t: number;
    field: string;
    old_value: string | null;
    new_value: string | null;
    old_name: string | null;
    new_name: string | null;
  }>(
    `select detected_at t, field, old_value, new_value,
            case when field = 'ceo_id' then (select name from characters where id = old_value) end old_name,
            case when field = 'ceo_id' then (select name from characters where id = new_value) end new_name
     from entity_changes where entity_type = 'corporation' and entity_id = ?
       and field in ('name', 'ticker', 'ceo_id', 'tax_rate', 'war_eligible', 'faction_id')`,
    id,
  ))
    out.push({
      t: c.t,
      type: "change",
      field: c.field,
      oldValue: c.old_value,
      newValue: c.new_value,
      oldName: c.old_name,
      newName: c.new_name,
    });

  return out.sort((a, b) => b.t - a.t);
}
