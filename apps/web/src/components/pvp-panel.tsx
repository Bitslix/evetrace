import {
  GANG_BUCKETS,
  PVP_LEVEL_LABEL,
  type PvpCount,
  type PvpLevel,
  type PvpPeriod,
  type PvpProfile,
  type PvpStats,
  pvpProfile,
  SPACE_LABELS,
  TZ_LABELS,
} from "@evetrace/analysis";
import { typeIconUrl } from "@evetrace/shared";
import { ExternalLinkIcon } from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { RefreshStatusHint, type StatusCopy } from "@/components/refresh-status";
import { SecStatus } from "@/components/sec-status";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { PvpView, RecentKillmail } from "@/lib/data/pvp";
import { fmtDate, fmtDateTime, fmtIsk, fmtNum, fmtRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { zkillMonthUrl } from "@/lib/zkill";

const FETCHING: StatusCopy = {
  failed: "zKillboard stats failed",
  failedTitle: "The worker gave up after several attempts. A later visit tries again.",
  running: "Loading the PvP record from zKillboard now…",
  runningTitle: "The worker is fetching this pilot's lifetime statistics.",
  retrying: "zKillboard stats failed",
  deferred: "Loading the PvP record · waiting for zKillboard",
  deferredTitle: "zKillboard allows one request per second; the worker continues by itself.",
  queued: "Loading the PvP record from zKillboard",
  queuedNoun: "zKillboard requests",
  idle: "Loading the PvP record from zKillboard…",
  idleTitle: "The fetch is queued; the tab fills in once the worker is done.",
};

const UPDATING: StatusCopy = {
  ...FETCHING,
  failed: "update failed",
  running: "updating…",
  retrying: "update failed",
  deferred: "updating · waiting",
  queued: "updating",
  idle: "updating…",
};

const KILL = "text-emerald-700 dark:text-emerald-400";
const LOSS = "text-red-700 dark:text-red-400";

const LEVEL_TONE: Record<PvpLevel, string> = {
  none: "bg-muted text-muted-foreground",
  little: "bg-muted text-foreground",
  occasional: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
  experienced: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  veteran: "bg-red-500/15 text-red-800 dark:text-red-300",
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const monthLabel = (m: string | null) => {
  if (!m) return "–";
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y ?? 2000, (mo ?? 1) - 1, 1)).toLocaleString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

/** One line for the header badge's tooltip and the top of the tab. */
export function pvpSummary(p: PvpProfile): string {
  const parts = [`${fmtNum(p.kills)} kills, ${fmtNum(p.losses)} losses`];
  if (p.firstMonth) parts.push(`since ${monthLabel(p.firstMonth)}`);
  if (p.space) parts.push(`mostly ${p.space.label} (${pct(p.space.share)})`);
  if (p.timezone) parts.push(`${p.timezone.label} timezone`);
  if (p.gang) parts.push(`typically ${p.gang.label}`);
  return parts.join(" · ");
}

/**
 * PewPew tab: the pilot's lifetime PvP record from zKillboard (level, totals and ranks, where /
 * when / in what fleet size, ship classes, months) and our own killmails of the last 12 months.
 */
export function PvpPanel({ view, characterId }: { view: PvpView; characterId: number }) {
  const { stats, fetchedAt, status } = view;
  const busy = status.state !== "idle" && status.state !== "failed";
  const profile = pvpProfile(stats);
  const zkill = `https://zkillboard.com/character/${characterId}/`;

  return (
    <div className="space-y-4" data-ui="pvp-panel">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {fetchedAt !== null && (
          <span title={fmtDateTime(fetchedAt)}>
            Lifetime record from{" "}
            <a
              href={zkill}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              zKillboard
            </a>{" "}
            · fetched {fmtRelative(fetchedAt)}
          </span>
        )}
        {(fetchedAt === null || busy) && (
          <RefreshStatusHint status={status} copy={fetchedAt === null ? FETCHING : UPDATING} />
        )}
      </div>

      {stats ? (
        <>
          <Verdict profile={profile} stats={stats} />
          <StatsTable stats={stats} />
          <Distribution stats={stats} categoryNames={view.categoryNames} />
          <ShipClasses stats={stats} names={view.groupNames} />
          <MonthlyHistory stats={stats} characterId={characterId} />
        </>
      ) : (
        fetchedAt !== null && (
          <EmptyState title="No PvP record" className="rounded-lg border border-dashed py-10">
            zKillboard has no kill or loss for this pilot. Mining, hauling, trading, industry and PvE leave no
            killmails as long as no ship is lost.
          </EmptyState>
        )
      )}

      <RecentKillmails rows={view.recent} older={view.recentIsOlder} />
    </div>
  );
}

function Fact({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-base font-medium break-words tabular-nums">{children}</div>
      {hint && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Verdict({ profile: p, stats }: { profile: PvpProfile; stats: PvpStats }) {
  return (
    <Card data-ui="pvp-verdict">
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className={cn("rounded-md px-2.5 py-1 text-base font-semibold", LEVEL_TONE[p.level])}>
            {PVP_LEVEL_LABEL[p.level]}
          </span>
          <span className="text-sm text-muted-foreground">{pvpSummary(p)}</span>
        </div>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Fact label="Kills / losses">
            <span className={KILL}>{fmtNum(p.kills)}</span> / <span className={LOSS}>{fmtNum(p.losses)}</span>
          </Fact>
          <Fact label="ISK efficiency" hint={`${fmtIsk(stats.totals.iskDestroyed)} destroyed`}>
            {p.iskEfficiency === null ? "–" : `${(p.iskEfficiency * 100).toFixed(1)}%`}
          </Fact>
          <Fact label="Active" hint={`${fmtNum(p.activeMonths)} months with killmails`}>
            {monthLabel(p.firstMonth)} → {monthLabel(p.lastMonth)}
          </Fact>
          <Fact label="Last 90 days" hint={p.recentKills ? "kills" : "no kills"}>
            {fmtNum(p.recentKills)}
          </Fact>
          <Fact
            label="Solo kills"
            hint={stats.avgGangSize ? `avg gang ${stats.avgGangSize.toFixed(1)}` : undefined}
          >
            {fmtNum(p.soloKills)}
          </Fact>
          <Fact label="Main space" hint={p.timezone ? `${p.timezone.label} TZ` : undefined}>
            {p.space ? `${p.space.label} ${pct(p.space.share)}` : "–"}
          </Fact>
        </div>
      </CardContent>
    </Card>
  );
}

function RatioBar({
  value,
  left,
  right,
  leftClass,
  rightClass,
  caption,
}: {
  value: number;
  left: string;
  right: string;
  leftClass: string;
  rightClass: string;
  caption?: string;
}) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="space-y-1">
      <div className="flex h-5 overflow-hidden rounded text-[11px] font-medium leading-5">
        <div className={cn("px-1.5 text-right", leftClass)} style={{ width: `${v}%` }}>
          {v >= 12 && `${v}%`}
        </div>
        <div className={cn("flex-1 px-1.5", rightClass)}>{100 - v >= 12 && `${100 - v}%`}</div>
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{left}</span>
        {caption && <span>{caption}</span>}
        <span>{right}</span>
      </div>
    </div>
  );
}

function StatsTable({ stats }: { stats: PvpStats }) {
  const t = stats.totals;
  const rk = stats.ranks.alltime?.ranks ?? {};
  const rows = [
    {
      label: "Ships",
      d: t.shipsDestroyed,
      dr: rk.shipsDestroyed,
      l: t.shipsLost,
      lr: rk.shipsLost,
      fmt: fmtNum,
    },
    {
      label: "Points",
      d: t.pointsDestroyed,
      dr: rk.pointsDestroyed,
      l: t.pointsLost,
      lr: rk.pointsLost,
      fmt: fmtNum,
    },
    { label: "ISK", d: t.iskDestroyed, dr: rk.iskDestroyed, l: t.iskLost, lr: rk.iskLost, fmt: fmtIsk },
  ];
  const recent = stats.ranks.recent?.ranks.overall;
  return (
    <div className="grid gap-4 lg:grid-cols-5">
      <Card className="py-0 lg:col-span-3">
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead />
                <TableHead className="text-right">Destroyed</TableHead>
                <TableHead className="text-right">Rank</TableHead>
                <TableHead className="text-right">Lost</TableHead>
                <TableHead className="text-right">Rank</TableHead>
                <TableHead className="text-right">Eff.</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="tabular-nums">
              {rows.map((r) => (
                <TableRow key={r.label}>
                  <TableCell className="font-medium">{r.label}</TableCell>
                  <TableCell className={cn("text-right", KILL)}>{r.fmt(r.d)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{fmtNum(r.dr)}</TableCell>
                  <TableCell className={cn("text-right", LOSS)}>{r.fmt(r.l)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{fmtNum(r.lr)}</TableCell>
                  <TableCell className="text-right">{(share(r.d, r.d + r.l) * 100).toFixed(1)}%</TableCell>
                </TableRow>
              ))}
              <TableRow>
                <TableCell className="font-medium">Overall rank</TableCell>
                <TableCell colSpan={5} className="text-right">
                  {fmtNum(rk.overall)} <span className="text-muted-foreground">all time</span>
                  {recent !== undefined && (
                    <>
                      {" · "}
                      {fmtNum(recent)} <span className="text-muted-foreground">last 90 days</span>
                    </>
                  )}
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Card className="lg:col-span-2">
        <CardContent className="space-y-5">
          {stats.dangerRatio !== null && (
            <RatioBar
              value={stats.dangerRatio}
              left="Dangerous"
              right="Snuggly"
              leftClass="bg-red-500/30 text-red-900 dark:text-red-100"
              rightClass="bg-emerald-500/25 text-emerald-900 dark:text-emerald-100"
            />
          )}
          {stats.gangRatio !== null && (
            <RatioBar
              value={stats.gangRatio}
              left="In a gang"
              right="Solo"
              caption={stats.avgGangSize ? `avg gang ${stats.avgGangSize.toFixed(1)}` : undefined}
              leftClass="bg-sky-500/25 text-sky-900 dark:text-sky-100"
              rightClass="bg-amber-500/25 text-amber-900 dark:text-amber-100"
            />
          )}
          <p className="text-xs text-muted-foreground">
            Dangerous: share of zKillboard points from kills rather than losses. Gang: share of kills made
            with other pilots.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

type LabelRow = readonly [key: string, label: string];

const ISK_BANDS: LabelRow[] = [
  ["isk:under1b", "< 1b ISK"],
  ["isk:1b+", "1–5b ISK"],
  ["isk:5b+", "5–10b ISK"],
  ["isk:10b+", "10–100b ISK"],
  ["isk:100b+", "100b–1t ISK"],
  ["isk:1t+", "1t+ ISK"],
];

const TYPES: LabelRow[] = [
  ["pvp", "PvP"],
  ["solo", "Solo"],
  ["ganked", "Ganked (highsec)"],
  ["concord", "Killed by CONCORD"],
  ["awox", "Awox (same corp)"],
  ["a:awox", "Awox (same alliance)"],
  ["capinv", "Capitals involved"],
  ["capital", "Capital victim"],
  ["super", "Supercapital victim"],
];

const FW: LabelRow[] = [
  ["fw:caldari", "Caldari"],
  ["fw:gallente", "Gallente"],
  ["fw:calgal", "Caldari / Gallente"],
  ["fw:amarr", "Amarr"],
  ["fw:minmatar", "Minmatar"],
  ["fw:amamin", "Amarr / Minmatar"],
];

const PERIODS: [PvpPeriod, string][] = [
  ["alltime", "All time"],
  ["recent", "Last 90 days"],
  ["weekly", "Last 7 days"],
];

function ShareBars({ rows, total }: { rows: { key: string; label: string; c: PvpCount }[]; total: number }) {
  const shown = rows.filter((r) => r.c.d + r.c.l > 0);
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">None.</p>;
  return (
    <ul className="space-y-2">
      {shown.map(({ key, label, c }) => {
        const n = c.d + c.l;
        return (
          <li key={key} className="space-y-1" title={`${fmtNum(c.d)} kills · ${fmtNum(c.l)} losses`}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{label}</span>
              <span className="shrink-0 text-xs tabular-nums">
                {fmtNum(n)} <span className="text-muted-foreground">· {pct(share(n, total))}</span>
              </span>
            </div>
            <div className="flex h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full bg-emerald-600/80" style={{ width: `${share(c.d, total) * 100}%` }} />
              <div className="h-full bg-red-600/80" style={{ width: `${share(c.l, total) * 100}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Distribution({ stats, categoryNames }: { stats: PvpStats; categoryNames: Record<number, string> }) {
  const sections = (labels: Record<string, PvpCount>) => {
    const pick = (defs: readonly LabelRow[]) =>
      defs.map(([key, label]) => ({ key, label, c: labels[key] ?? { d: 0, l: 0 } }));
    const cats = Object.entries(labels)
      .filter(([k]) => k.startsWith("cat:"))
      .map(([key, c]) => ({ key, label: categoryNames[Number(key.slice(4))] ?? key, c }))
      .sort((a, b) => b.c.d + b.c.l - (a.c.d + a.c.l));
    return [
      { title: "Timezone", rows: pick(TZ_LABELS) },
      { title: "Space", rows: pick(SPACE_LABELS) },
      { title: "Engagement size", rows: pick([["solo", "Solo"], ...GANG_BUCKETS]) },
      { title: "ISK value", rows: pick(ISK_BANDS) },
      { title: "Killmail types", rows: pick(TYPES) },
      { title: "Victim category", rows: cats },
      { title: "Faction warfare", rows: pick(FW) },
    ];
  };
  return (
    <Card>
      <Tabs defaultValue="alltime" className="gap-0">
        <CardHeader className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Activity distribution</CardTitle>
            <CardDescription>
              Killmails by zKillboard's labels. Green part of a bar = kills, red = losses.
            </CardDescription>
          </div>
          <TabsList>
            {PERIODS.map(([p, label]) => (
              <TabsTrigger key={p} value={p}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </CardHeader>
        {PERIODS.map(([p]) => {
          const labels = stats.labels[p];
          const pvp = labels.pvp;
          const total =
            p === "alltime"
              ? stats.totals.shipsDestroyed + stats.totals.shipsLost
              : pvp
                ? pvp.d + pvp.l
                : Object.values(labels).reduce((s, c) => s + c.d + c.l, 0);
          return (
            <TabsContent key={p} value={p}>
              <CardContent className="pt-4">
                {Object.keys(labels).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No killmails in this period.</p>
                ) : (
                  <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
                    {sections(labels).map((s) => (
                      <div key={s.title} className="space-y-2">
                        <h4 className="text-sm font-medium">{s.title}</h4>
                        <ShareBars rows={s.rows} total={total} />
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </TabsContent>
          );
        })}
      </Tabs>
    </Card>
  );
}

function ShipClasses({ stats, names }: { stats: PvpStats; names: Record<number, string> }) {
  const groups = [...stats.groups].sort((a, b) => b.d + b.l - (a.d + a.l));
  if (groups.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Ship classes</CardTitle>
        <CardDescription>Killed and lost by ship or structure class, most frequent first.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="gap-x-8 sm:columns-2 lg:columns-3 xl:columns-4">
          {groups.map((g) => (
            <li
              key={g.groupId}
              className="flex break-inside-avoid items-baseline justify-between gap-3 border-b border-border/50 py-1 text-sm"
              title={`${fmtIsk(g.iskD)} destroyed · ${fmtIsk(g.iskL)} lost`}
            >
              <span className="min-w-0 truncate">{names[g.groupId] ?? `Group ${g.groupId}`}</span>
              <span className="shrink-0 tabular-nums">
                <span className={KILL}>{fmtNum(g.d)}</span>
                <span className="text-muted-foreground"> / </span>
                <span className={LOSS}>{fmtNum(g.l)}</span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function MonthlyHistory({ stats, characterId }: { stats: PvpStats; characterId: number }) {
  const months = [...stats.months].reverse();
  if (months.length === 0) return null;
  const entity = { kind: "character" as const, id: characterId };
  let year = "";
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="pb-4">
        <CardTitle className="text-base">Monthly history</CardTitle>
        <CardDescription>
          Every month with a kill or loss, newest first. Click a month for zKillboard.
        </CardDescription>
      </CardHeader>
      <CardContent className="max-h-[32rem] overflow-auto px-0">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Kills</TableHead>
              <TableHead className="text-right">Points</TableHead>
              <TableHead className="text-right">ISK</TableHead>
              <TableHead className="text-right">Losses</TableHead>
              <TableHead className="text-right">Points</TableHead>
              <TableHead className="text-right">ISK</TableHead>
              <TableHead className="text-right">Efficiency</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {months.flatMap((m) => {
              const [y, mo] = m.month.split("-");
              const rows: ReactNode[] = [];
              if (y !== year) {
                year = y ?? "";
                rows.push(
                  <TableRow key={`y${y}`} className="bg-muted/40 hover:bg-muted/40">
                    <TableCell colSpan={8} className="py-1 font-medium">
                      {y}
                    </TableCell>
                  </TableRow>,
                );
              }
              const eff = share(m.iskDestroyed, m.iskDestroyed + m.iskLost);
              rows.push(
                <TableRow key={m.month}>
                  <TableCell>
                    <a
                      href={zkillMonthUrl(entity, Number(y), Number(mo))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {new Date(Date.UTC(Number(y), Number(mo) - 1, 1)).toLocaleString("en-US", {
                        month: "long",
                        timeZone: "UTC",
                      })}
                    </a>
                  </TableCell>
                  <TableCell className={cn("text-right", KILL)}>{fmtNum(m.shipsDestroyed)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {fmtNum(m.pointsDestroyed)}
                  </TableCell>
                  <TableCell className="text-right">{fmtIsk(m.iskDestroyed)}</TableCell>
                  <TableCell className={cn("text-right", LOSS)}>{fmtNum(m.shipsLost)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{fmtNum(m.pointsLost)}</TableCell>
                  <TableCell className="text-right">{fmtIsk(m.iskLost)}</TableCell>
                  <TableCell className="text-right">{(eff * 100).toFixed(1)}%</TableCell>
                </TableRow>,
              );
              return rows;
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function ShipIcon({ id }: { id: number | null }) {
  if (!id) return <span className="inline-block size-6 shrink-0 rounded-sm bg-muted" />;
  return (
    // biome-ignore lint/performance/noImgElement: tiny static icon from the EVE image server
    <img src={typeIconUrl(id, 32)} alt="" width={24} height={24} className="size-6 shrink-0 rounded-sm" />
  );
}

function RecentKillmails({ rows, older }: { rows: RecentKillmail[]; older: boolean }) {
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="pb-4">
        <CardTitle className="text-base">
          {older ? "Latest killmails" : "Killmails of the last 12 months"}
        </CardTitle>
        <CardDescription>
          {rows.length === 0
            ? "None on record here yet."
            : older
              ? "Nothing in the last 12 months; these are the latest ones on record here."
              : `${fmtNum(rows.length)}${rows.length >= 200 ? "+" : ""} killmails on record here, newest first. Click one to open it on zKillboard.`}
        </CardDescription>
      </CardHeader>
      {rows.length > 0 && (
        <CardContent className="max-h-[36rem] overflow-auto px-0">
          <ul className="divide-y divide-border/60" data-ui="pvp-killmails">
            {rows.map((k) => (
              <li key={k.id}>
                <a
                  href={`https://zkillboard.com/kill/${k.id}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    "grid grid-cols-[5.5rem_1fr_auto] items-center gap-x-3 gap-y-0.5 border-l-2 px-4 py-2 text-sm hover:bg-muted/50 md:grid-cols-[5.5rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,0.9fr)_6rem]",
                    k.isLoss ? "border-l-red-600" : "border-l-emerald-600",
                  )}
                >
                  <span className="text-xs text-muted-foreground tabular-nums" title={fmtDateTime(k.time)}>
                    {fmtDate(k.time)}
                    <span className={cn("block font-medium", k.isLoss ? LOSS : KILL)}>
                      {k.isLoss ? "Loss" : k.solo ? "Solo kill" : "Kill"}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <ShipIcon id={k.victimShipId} />
                    <span className="min-w-0">
                      <span className="block truncate">
                        {k.victimShipName ?? `#${k.victimShipId ?? "?"}`}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {k.isLoss
                          ? "lost by this pilot"
                          : k.victimId === null
                            ? "no pilot (structure or NPC)"
                            : (k.victimName ?? "name not loaded yet")}
                        {!k.isLoss && k.victimCorpTicker && ` [${k.victimCorpTicker}]`}
                      </span>
                    </span>
                  </span>
                  <span className="hidden min-w-0 items-center gap-2 md:flex">
                    {k.isLoss ? (
                      <span className="text-xs text-muted-foreground">
                        {k.attackers} attacker{k.attackers === 1 ? "" : "s"}
                      </span>
                    ) : (
                      <>
                        <ShipIcon id={k.ownShipId} />
                        <span className="min-w-0">
                          <span className="block truncate">{k.ownShipName ?? "–"}</span>
                          <span className="block text-xs text-muted-foreground">
                            flown · {k.attackers} attacker{k.attackers === 1 ? "" : "s"}
                          </span>
                        </span>
                      </>
                    )}
                  </span>
                  <span className="hidden min-w-0 md:block">
                    <span className="flex items-center gap-1.5 truncate">
                      {k.systemName ?? "–"}{" "}
                      <SecStatus value={k.security} range="system" className="text-xs" />
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{k.region}</span>
                  </span>
                  <span className="flex items-center justify-end gap-1 text-right tabular-nums">
                    {fmtIsk(k.value)}
                    <ExternalLinkIcon className="size-3 text-muted-foreground" />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}
