/**
 * Lifetime PvP record from zKillboard's stats API (/api/stats/characterID/<id>/): one request
 * gives totals, ranks, monthly history, ship classes and zKillboard's own label counts (timezone,
 * space, gang size, …) over the pilot's whole life, where our own killmail table only holds the
 * latest few hundred. `trimZkbStats` keeps what the PewPew tab shows; `pvpProfile` sums it up for
 * a recruiter.
 */

/** Ships destroyed (kills) and lost under one zKillboard label or ship group. */
export interface PvpCount {
  d: number;
  l: number;
}

export interface PvpMetrics {
  shipsDestroyed: number;
  shipsLost: number;
  pointsDestroyed: number;
  pointsLost: number;
  iskDestroyed: number;
  iskLost: number;
}

export type PvpRanks = Partial<Record<keyof PvpMetrics | "overall", number>>;

/** zKillboard's periods: whole life, last 90 days, last 7 days. */
export type PvpPeriod = "alltime" | "recent" | "weekly";

export interface PvpMonth extends PvpMetrics {
  /** "2014-06" */
  month: string;
}

export interface PvpGroup extends PvpCount {
  groupId: number;
  iskD: number;
  iskL: number;
}

export interface PvpStats {
  totals: PvpMetrics & { soloKills: number; soloLosses: number };
  /** % of the pilot's points that come from kills, zKillboard's "Dangerous" bar. */
  dangerRatio: number | null;
  /** % of kills made in a gang rather than solo. */
  gangRatio: number | null;
  avgGangSize: number | null;
  ranks: Partial<Record<PvpPeriod, { metrics: PvpMetrics; ranks: PvpRanks }>>;
  /** zKillboard label ("tz:eu", "loc:lowsec", "#:5+", …) → kills / losses, per period. */
  labels: Record<PvpPeriod, Record<string, PvpCount>>;
  groups: PvpGroup[];
  /** Oldest first. */
  months: PvpMonth[];
  /**
   * Ship types the pilot flew on kills, lifetime, most kills first (zKillboard's "topAllTime").
   * Missing in records cached before it was kept.
   */
  ships?: { typeId: number; kills: number }[];
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" && !Array.isArray(v) ? (v as Raw) : {});
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function metrics(r: Raw): PvpMetrics {
  return {
    shipsDestroyed: num(r.shipsDestroyed),
    shipsLost: num(r.shipsLost),
    pointsDestroyed: num(r.pointsDestroyed),
    pointsLost: num(r.pointsLost),
    iskDestroyed: Math.round(num(r.iskDestroyed)),
    iskLost: Math.round(num(r.iskLost)),
  };
}

function labels(r: unknown): Record<string, PvpCount> {
  const out: Record<string, PvpCount> = {};
  for (const [k, v] of Object.entries(obj(r))) {
    const c = obj(v);
    const d = num(c.shipsDestroyed);
    const l = num(c.shipsLost);
    if (d || l) out[k] = { d, l };
  }
  return out;
}

/**
 * The parts of a zKillboard stats answer the PewPew tab needs (about a tenth of its size).
 * null when zKillboard has no kill or loss for the pilot at all.
 */
export function trimZkbStats(raw: unknown): PvpStats | null {
  const r = obj(raw);
  const totals = { ...metrics(r), soloKills: num(r.soloKills), soloLosses: num(r.soloLosses) };
  if (totals.shipsDestroyed + totals.shipsLost === 0) return null;

  const ranks: PvpStats["ranks"] = {};
  for (const period of ["alltime", "recent", "weekly"] as const) {
    const p = obj(obj(obj(r.rankings)[period]).all);
    if (!p.metrics) continue;
    const rk: PvpRanks = {};
    for (const [k, v] of Object.entries(obj(p.ranks))) if (typeof v === "number") rk[k as keyof PvpRanks] = v;
    ranks[period] = { metrics: metrics(obj(p.metrics)), ranks: rk };
  }

  const groups = Object.values(obj(r.groups))
    .map((g) => {
      const o = obj(g);
      return {
        groupId: num(o.groupID),
        d: num(o.shipsDestroyed),
        l: num(o.shipsLost),
        iskD: Math.round(num(o.iskDestroyed)),
        iskL: Math.round(num(o.iskLost)),
      };
    })
    .filter((g) => g.groupId && g.d + g.l > 0);

  const months = Object.values(obj(r.months))
    .map((m) => {
      const o = obj(m);
      const y = num(o.year);
      const mo = num(o.month);
      return { month: `${y}-${String(mo).padStart(2, "0")}`, ...metrics(o), y, mo };
    })
    .filter((m) => m.y > 2000 && m.mo >= 1 && m.mo <= 12 && m.shipsDestroyed + m.shipsLost > 0)
    .sort((a, b) => a.month.localeCompare(b.month))
    .map(({ y: _y, mo: _mo, ...m }) => m);

  return {
    totals,
    dangerRatio: numOrNull(r.dangerRatio),
    gangRatio: numOrNull(r.gangRatio),
    avgGangSize: numOrNull(r.avgGangSize),
    ranks,
    labels: { alltime: labels(r.labels), recent: labels(r.recentLabels), weekly: labels(r.weeklyLabels) },
    groups,
    months,
    ships: topShips(r.topAllTime),
  };
}

function topShips(raw: unknown): { typeId: number; kills: number }[] {
  const list = Array.isArray(raw) ? raw : [];
  const data = obj(list.find((x) => obj(x).type === "ship")).data;
  return (Array.isArray(data) ? data : [])
    .map((x) => ({ typeId: num(obj(x).shipTypeID), kills: num(obj(x).kills) }))
    .filter((x) => x.typeId > 0 && x.kills > 0);
}

/** zKillboard's engagement buckets: "#:5+" means 5–9 attackers, up to the next bucket. */
export const GANG_BUCKETS = [
  ["#:1", "1 attacker"],
  ["#:2+", "2–4 attackers"],
  ["#:5+", "5–9 attackers"],
  ["#:10+", "10–24 attackers"],
  ["#:25+", "25–49 attackers"],
  ["#:50+", "50–99 attackers"],
  ["#:100+", "100–999 attackers"],
  ["#:1000+", "1,000+ attackers"],
] as const;

export const SPACE_LABELS = [
  ["loc:highsec", "Highsec"],
  ["loc:lowsec", "Lowsec"],
  ["loc:nullsec", "Nullsec"],
  ["loc:w-space", "W-Space"],
] as const;

export const TZ_LABELS = [
  ["tz:au", "AU / China"],
  ["tz:ru", "Russia"],
  ["tz:eu", "Europe"],
  ["tz:use", "USA East"],
  ["tz:usw", "USA West"],
] as const;

export type PvpLevel = "none" | "little" | "occasional" | "experienced" | "veteran";

export const PVP_LEVEL_LABEL: Record<PvpLevel, string> = {
  none: "No PvP record",
  little: "Little PvP",
  occasional: "Occasional PvP",
  experienced: "Experienced PvP pilot",
  veteran: "Veteran PvP pilot",
};

/** Kills needed for each level. */
const LEVELS: [PvpLevel, number][] = [
  ["veteran", 1000],
  ["experienced", 250],
  ["occasional", 25],
  ["little", 1],
];

export interface PvpShare {
  key: string;
  label: string;
  count: number;
  /** Of all the pilot's killmails, 0–1. */
  share: number;
}

export interface PvpProfile {
  level: PvpLevel;
  kills: number;
  losses: number;
  /** ISK destroyed / (destroyed + lost), 0–1; null without any ISK on record. */
  iskEfficiency: number | null;
  soloKills: number;
  firstMonth: string | null;
  lastMonth: string | null;
  /** Months with at least one kill or loss. */
  activeMonths: number;
  /** Kills in zKillboard's last 90 days. */
  recentKills: number;
  space: PvpShare | null;
  timezone: PvpShare | null;
  /** Most common number of attackers on the pilot's kills. */
  gang: PvpShare | null;
}

function top(
  counts: Record<string, PvpCount>,
  keys: readonly (readonly [string, string])[],
  total: number,
  side: "both" | "kills" = "both",
) {
  let best: PvpShare | null = null;
  for (const [key, label] of keys) {
    const c = counts[key];
    const count = c ? (side === "kills" ? c.d : c.d + c.l) : 0;
    if (count > 0 && (!best || count > best.count))
      best = { key, label, count, share: total ? count / total : 0 };
  }
  return best;
}

/** What a recruiter wants at a glance: how much PvP, where, when, and in what kind of fleet. */
export function pvpProfile(stats: PvpStats | null): PvpProfile {
  if (!stats)
    return {
      level: "none",
      kills: 0,
      losses: 0,
      iskEfficiency: null,
      soloKills: 0,
      firstMonth: null,
      lastMonth: null,
      activeMonths: 0,
      recentKills: 0,
      space: null,
      timezone: null,
      gang: null,
    };
  const { totals, labels } = stats;
  const kills = totals.shipsDestroyed;
  const losses = totals.shipsLost;
  const all = labels.alltime;
  const isk = totals.iskDestroyed + totals.iskLost;
  return {
    level: LEVELS.find(([, min]) => kills >= min)?.[0] ?? "none",
    kills,
    losses,
    iskEfficiency: isk > 0 ? totals.iskDestroyed / isk : null,
    soloKills: totals.soloKills,
    firstMonth: stats.months[0]?.month ?? null,
    lastMonth: stats.months.at(-1)?.month ?? null,
    activeMonths: stats.months.length,
    recentKills: stats.ranks.recent?.metrics.shipsDestroyed ?? 0,
    space: top(all, SPACE_LABELS, kills + losses),
    timezone: top(all, TZ_LABELS, kills + losses),
    gang: top(all, GANG_BUCKETS, kills, "kills"),
  };
}

/**
 * Kills and losses per month ("2014-06") for an activity chart: our own killmails cover only the
 * live feed and zKillboard's latest ~200, its monthly totals the whole career. Each month takes the
 * larger count of the two (the current month can be ahead in our own table). Oldest first.
 */
export function lifetimeMonthly(
  ours: readonly { month: string; kills: number; losses: number }[],
  stats: PvpStats | null | undefined,
): { month: string; kills: number; losses: number }[] {
  if (!stats?.months.length) return [...ours];
  const byMonth = new Map(ours.map((m) => [m.month, { ...m }]));
  for (const m of stats.months) {
    const row = byMonth.get(m.month) ?? { month: m.month, kills: 0, losses: 0 };
    row.kills = Math.max(row.kills, m.shipsDestroyed);
    row.losses = Math.max(row.losses, m.shipsLost);
    byMonth.set(m.month, row);
  }
  return [...byMonth.values()].sort((a, b) => (a.month < b.month ? -1 : 1));
}

/** Lifetime kills per gang size from zKillboard's labels; empty when it has none. */
export function lifetimeGangSizes(stats: PvpStats | null | undefined): { bucket: string; kills: number }[] {
  const labels = stats?.labels.alltime ?? {};
  return GANG_BUCKETS.map(([key, label]) => ({ bucket: label, kills: labels[key]?.d ?? 0 })).filter(
    (g) => g.kills > 0,
  );
}
