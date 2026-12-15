import { estimateTimezone, type TimezoneLabel } from "./activity";

/**
 * Killmail activity profile of a character, corporation or alliance, computed from the database
 * the caller passes in (the web app live, the worker ahead of time for the biggest ones).
 */
export interface ActivityData {
  totals: { kills: number; losses: number; iskDestroyed: number; iskLost: number; solo: number };
  firstAt: number | null;
  lastAt: number | null;
  /** [weekday 0=Mon..6=Sun][hour 0..23] killmail count (kills + losses), UTC. */
  heat: number[][];
  timezone: { label: TimezoneLabel; peakHourUtc: number; confidence: number } | null;
  monthly: { month: string; kills: number; losses: number }[];
  gangSize: { bucket: string; kills: number }[];
  ships: { typeId: number; name: string | null; group: string | null; flown: number; lost: number }[];
  regions: { id: number; name: string | null; count: number }[];
  systems: {
    id: number;
    name: string | null;
    security: number | null;
    region: string | null;
    count: number;
  }[];
  /** Corporation/alliance only: members with the most kills. */
  pilots: { id: number; name: string | null; kills: number }[];
}

export type ActivityKind = "character" | "corporation" | "alliance";

/** Read-only access to the evetrace database: rows of one statement. */
export interface SqlReader {
  all<T>(sql: string, ...params: unknown[]): T[];
}

/** killmail_participants column per entity kind. */
export const ACTIVITY_COLUMN: Record<ActivityKind, string> = {
  character: "character_id",
  corporation: "corporation_id",
  alliance: "alliance_id",
};

/**
 * Corporations and alliances with at least this many killmail participant rows have their
 * profile computed by the worker (it takes seconds) instead of on a page visit.
 */
export const ACTIVITY_PRECOMPUTE_MIN_ROWS = 20_000;

/** kv_cache key of a precomputed profile: { at: unix seconds, data: ActivityData }. */
export const activityProfileKey = (kind: ActivityKind, id: number) => `activity:${kind}:${id}`;

/** kv_cache key of the running sums behind a precomputed profile (see {@link ActivityState}). */
export const activityStateKey = (kind: ActivityKind, id: number) => `activity-state:${kind}:${id}`;

/** Bumped whenever the sums change shape or meaning: a stored state of another version is recounted. */
export const ACTIVITY_STATE_VERSION = 1;

/** A stored state is recounted from scratch at least this often, whatever the checks say. */
export const ACTIVITY_FULL_EVERY_S = 7 * 86_400;

/**
 * Running sums of an entity's activity, from which {@link ActivityData} follows (names aside). The
 * profile only ever adds up killmails, with no time window, and killmail participant rows are only
 * ever inserted (one killmail in one transaction), so the sums for the rows up to `upTo` plus those
 * for the rows after it are the sums of all of them. Rows are told apart by rowid, not by killmail
 * time: a backfilled killmail from years ago is new all the same.
 */
export interface ActivityState {
  v: number;
  /** killmail_participants rowid the sums are counted up to (inclusive). */
  upTo: number;
  /** This entity's participant rows with rowid ≤ upTo: a different count means rows went missing or moved. */
  rows: number;
  /** Unix seconds of the last count from scratch. */
  fullAt: number;
  totals: ActivityData["totals"];
  firstAt: number | null;
  lastAt: number | null;
  heat: number[][];
  hours: number[];
  /** [month, kills, losses] */
  months: [string, number, number][];
  /** [bucket, kills] */
  gangs: [string, number][];
  /** [solar system id, killmails] */
  systems: [number, number][];
  /** [ship type id, flown, lost] */
  ships: [number, number, number][];
  /** [character id, kills] (corporation/alliance only) */
  pilots: [number, number][];
}

/** {@link ActivityState} while it is being added to. */
interface Sums {
  totals: ActivityData["totals"];
  firstAt: number | null;
  lastAt: number | null;
  heat: number[][];
  hours: number[];
  months: Map<string, { kills: number; losses: number }>;
  gangs: Map<string, number>;
  systems: Map<number, number>;
  ships: Map<number, { flown: number; lost: number }>;
  pilots: Map<number, number>;
}

function emptySums(): Sums {
  return {
    totals: { kills: 0, losses: 0, iskDestroyed: 0, iskLost: 0, solo: 0 },
    firstAt: null,
    lastAt: null,
    heat: Array.from({ length: 7 }, () => new Array<number>(24).fill(0)),
    hours: new Array<number>(24).fill(0),
    months: new Map(),
    gangs: new Map(),
    systems: new Map(),
    ships: new Map(),
    pilots: new Map(),
  };
}

function fromState(s: ActivityState): Sums {
  return {
    totals: { ...s.totals },
    firstAt: s.firstAt,
    lastAt: s.lastAt,
    heat: s.heat.map((d) => [...d]),
    hours: [...s.hours],
    months: new Map(s.months.map(([m, kills, losses]) => [m, { kills, losses }])),
    gangs: new Map(s.gangs),
    systems: new Map(s.systems),
    ships: new Map(s.ships.map(([t, flown, lost]) => [t, { flown, lost }])),
    pilots: new Map(s.pilots),
  };
}

function toState(sums: Sums, upTo: number, rows: number, fullAt: number): ActivityState {
  return {
    v: ACTIVITY_STATE_VERSION,
    upTo,
    rows,
    fullAt,
    totals: sums.totals,
    firstAt: sums.firstAt,
    lastAt: sums.lastAt,
    heat: sums.heat,
    hours: sums.hours,
    months: [...sums.months].map(([m, v]) => [m, v.kills, v.losses]),
    gangs: [...sums.gangs],
    systems: [...sums.systems],
    ships: [...sums.ships].map(([t, v]) => [t, v.flown, v.lost]),
    pilots: [...sums.pilots],
  };
}

const gangBucket = (attackers: number) =>
  attackers === 1
    ? "Solo"
    : attackers <= 5
      ? "2–5"
      : attackers <= 15
        ? "6–15"
        : attackers <= 50
          ? "16–50"
          : "50+";

/** Participant rows with rowid in (from, to]; no bounds: all of them. */
interface RowRange {
  from?: number;
  to?: number;
}

/**
 * The range as SQL. `+rowid` keeps the planner on the entity's index (which holds the rowid, so the
 * range is checked there before the row is read): a bare rowid range may pick a scan of the table.
 */
const rangeSql = ({ from, to }: RowRange, ref = "+rowid") =>
  `${from === undefined ? "" : ` and ${ref} > ${Math.trunc(from)}`}${to === undefined ? "" : ` and ${ref} <= ${Math.trunc(to)}`}`;

/**
 * Adds the entity's participant rows in `range` to `sums`. A killmail's rows are inserted together,
 * so a killmail is either wholly inside the range or wholly outside: counting distinct killmails per
 * range and adding the counts up gives the distinct count over all ranges.
 */
function addRows(db: SqlReader, sums: Sums, kind: ActivityKind, id: number, range: RowRange): void {
  const col = ACTIVITY_COLUMN[kind];
  const rows = rangeSql(range);

  // One row per (killmail, side) for this entity, read once and summed up here. A big alliance
  // has ~90k of them behind 1.7M participant rows; six GROUP BY passes over that cost ~8 s.
  const mine = db.all<{
    is_victim: number;
    time: number;
    total_value: number | null;
    attacker_count: number;
    solar_system_id: number;
  }>(
    `select m.is_victim, k.time, k.total_value, k.attacker_count, k.solar_system_id
     from (select distinct killmail_id, is_victim from killmail_participants where ${col} = ?${rows}) m
     join killmails k on k.id = m.killmail_id`,
    id,
  );

  const { totals, heat, hours, months, gangs, systems } = sums;
  for (const r of mine) {
    const kill = r.is_victim === 0;
    if (kill) {
      totals.kills++;
      totals.iskDestroyed += r.total_value ?? 0;
      if (r.attacker_count === 1) totals.solo++;
      const bucket = gangBucket(r.attacker_count);
      gangs.set(bucket, (gangs.get(bucket) ?? 0) + 1);
    } else {
      totals.losses++;
      totals.iskLost += r.total_value ?? 0;
    }
    if (sums.firstAt === null || r.time < sums.firstAt) sums.firstAt = r.time;
    if (sums.lastAt === null || r.time > sums.lastAt) sums.lastAt = r.time;
    const d = new Date(r.time * 1000);
    const h = d.getUTCHours();
    const day = heat[(d.getUTCDay() + 6) % 7] as number[];
    day[h] = (day[h] ?? 0) + 1;
    hours[h] = (hours[h] ?? 0) + 1;
    const month = d.toISOString().slice(0, 7);
    const m = months.get(month) ?? { kills: 0, losses: 0 };
    if (kill) m.kills++;
    else m.losses++;
    months.set(month, m);
    systems.set(r.solar_system_id, (systems.get(r.solar_system_id) ?? 0) + 1);
  }

  for (const r of db.all<{ t: number; flown: number; lost: number }>(
    `select ship_type_id t, sum(is_victim = 0) flown, sum(is_victim = 1) lost
     from killmail_participants
     where ${col} = ? and ship_type_id is not null and ship_type_id != 670${rows}
     group by ship_type_id`,
    id,
  )) {
    const s = sums.ships.get(r.t) ?? { flown: 0, lost: 0 };
    s.flown += r.flown;
    s.lost += r.lost;
    sums.ships.set(r.t, s);
  }

  if (kind !== "character")
    for (const r of db.all<{ c: number; n: number }>(
      `select character_id c, count(distinct killmail_id) n
       from killmail_participants
       where ${col} = ? and is_victim = 0 and character_id is not null${rows}
       group by character_id`,
      id,
    ))
      sums.pilots.set(r.c, (sums.pilots.get(r.c) ?? 0) + r.n);
}

/** Ties are broken by id, so a profile summed up in steps reads the same as one counted at once. */
const byCount = <T extends { id: number; count: number }>(a: T, b: T) => b.count - a.count || a.id - b.id;

/** The profile from the sums, with the names of what made the top lists. */
function finish(db: SqlReader, kind: ActivityKind, sums: Sums): ActivityData {
  const monthly = [...sums.months]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([month, v]) => ({ month, ...v }));
  const order = ["Solo", "2–5", "6–15", "16–50", "50+"];
  const gangSize = order
    .filter((b) => sums.gangs.has(b))
    .map((bucket) => ({ bucket, kills: sums.gangs.get(bucket) ?? 0 }));

  // Names and regions only for the systems seen (a few thousand at most).
  const known = db.all<{
    id: number;
    name: string | null;
    security: number | null;
    region_id: number | null;
    region: string | null;
  }>(
    `select s.id, s.name, s.security, s.region_id, r.name region
     from sde_systems s left join sde_regions r on r.id = s.region_id
     where s.id in (select value from json_each(?))`,
    JSON.stringify([...sums.systems.keys()]),
  );
  const systems = known
    .map((s) => ({
      id: s.id,
      name: s.name,
      security: s.security,
      region: s.region,
      count: sums.systems.get(s.id) ?? 0,
    }))
    .sort(byCount)
    .slice(0, 8);
  const byRegion = new Map<number, { id: number; name: string | null; count: number }>();
  for (const s of known) {
    // Same as the inner join on sde_regions it replaces: systems without a known region are left out.
    if (s.region_id === null || s.region === null) continue;
    const r = byRegion.get(s.region_id) ?? { id: s.region_id, name: s.region, count: 0 };
    r.count += sums.systems.get(s.id) ?? 0;
    byRegion.set(s.region_id, r);
  }
  const regions = [...byRegion.values()].sort(byCount).slice(0, 8);

  const topShips = [...sums.ships]
    .map(([id, v]) => ({ id, count: v.flown + v.lost, ...v }))
    .sort(byCount)
    .slice(0, 10);
  const types = new Map(
    db
      .all<{ id: number; name: string | null; group: string | null }>(
        `select t.id, t.name, g.name "group" from sde_types t left join sde_groups g on g.id = t.group_id
         where t.id in (select value from json_each(?))`,
        JSON.stringify(topShips.map((s) => s.id)),
      )
      .map((t) => [t.id, t]),
  );
  const ships = topShips.map((s) => ({
    typeId: s.id,
    name: types.get(s.id)?.name ?? null,
    group: types.get(s.id)?.group ?? null,
    flown: s.flown,
    lost: s.lost,
  }));

  let pilots: ActivityData["pilots"] = [];
  if (kind !== "character") {
    const top = [...sums.pilots]
      .map(([id, count]) => ({ id, count }))
      .sort(byCount)
      .slice(0, 10);
    const names = new Map(
      db
        .all<{ id: number; name: string | null }>(
          `select id, name from characters where id in (select value from json_each(?))`,
          JSON.stringify(top.map((p) => p.id)),
        )
        .map((c) => [c.id, c.name]),
    );
    pilots = top.map((p) => ({ id: p.id, name: names.get(p.id) ?? null, kills: p.count }));
  }

  return {
    totals: { ...sums.totals },
    firstAt: sums.firstAt,
    lastAt: sums.lastAt,
    heat: sums.heat,
    timezone: estimateTimezone(sums.hours),
    monthly,
    gangSize,
    ships,
    regions,
    systems,
    pilots,
  };
}

/**
 * For corps/alliances a killmail counts once per side even if many members were on it. Slow for
 * big entities (a large alliance: ~1.7M participant rows, ~5 s cold).
 */
export function buildActivityProfile(db: SqlReader, kind: ActivityKind, id: number): ActivityData {
  const sums = emptySums();
  addRows(db, sums, kind, id, {});
  return finish(db, kind, sums);
}

export interface ActivityRefresh {
  data: ActivityData;
  state: ActivityState;
  /** full: counted from scratch; delta: only the rows since `prev`; unchanged: nothing new. */
  mode: "full" | "delta" | "unchanged";
  /** This entity's participant rows read for it. */
  read: number;
}

/**
 * {@link buildActivityProfile} for the worker, which keeps the sums behind it: only the participant
 * rows inserted since `prev` are read. The biggest alliance has ~2,700 new killmails in six hours
 * against 213k in all. Counted from scratch when there is no usable `prev`: none, another version,
 * older than {@link ACTIVITY_FULL_EVERY_S}, or its rows no longer add up (deleted, or rowids
 * renumbered by a VACUUM).
 */
export function refreshActivityProfile(
  db: SqlReader,
  kind: ActivityKind,
  id: number,
  prev: ActivityState | undefined,
  now = Math.floor(Date.now() / 1000),
): ActivityRefresh {
  const col = ACTIVITY_COLUMN[kind];
  // The entity's index answers this on its own (it holds the rowid).
  const count = (range: RowRange) =>
    db.all<{ n: number }>(
      `select count(*) n from killmail_participants where ${col} = ?${rangeSql(range)}`,
      id,
    )[0]?.n ?? 0;
  // Every row up to here is committed (one writer, rowids handed out in order): reading up to it in
  // several statements gives one consistent picture.
  const top = db.all<{ top: number | null }>(`select max(rowid) top from killmail_participants`)[0]?.top ?? 0;

  const usable =
    prev &&
    prev.v === ACTIVITY_STATE_VERSION &&
    now - prev.fullAt < ACTIVITY_FULL_EVERY_S &&
    prev.upTo <= top &&
    count({ to: prev.upTo }) === prev.rows;

  if (!prev || !usable) {
    const sums = emptySums();
    const rows = count({ to: top });
    addRows(db, sums, kind, id, { to: top });
    return { data: finish(db, kind, sums), state: toState(sums, top, rows, now), mode: "full", read: rows };
  }

  const range = { from: prev.upTo, to: top };
  const added = count(range);
  const sums = fromState(prev);
  if (added === 0)
    return {
      data: finish(db, kind, sums),
      state: { ...prev, upTo: top },
      mode: "unchanged",
      read: 0,
    };
  addRows(db, sums, kind, id, range);
  return {
    data: finish(db, kind, sums),
    state: toState(sums, top, prev.rows + added, prev.fullAt),
    mode: "delta",
    read: added,
  };
}
