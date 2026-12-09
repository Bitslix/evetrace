"use client";

import type { MembershipPoint } from "@evetrace/analysis";
import { LoaderCircleIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "@/components/empty-state";
import type { MembershipData } from "@/lib/data/membership";
import { axisProps, fmtBucket, fmtTick, LegendItem, SERIES, Segmented, TooltipBox } from "./chart-bits";

type Range = "all" | "year";

/** A stretch of war time (merged wars), unix seconds. */
export interface WarBand {
  start: number;
  end: number;
  ongoing: boolean;
  wars: number;
}

/** War time is shaded behind both charts; a quiet red keeps it behind the data. */
const WAR_FILL = "var(--destructive)";
const WAR_OPACITY = 0.12;

/** Map war periods onto the chart's buckets (the x axis is categorical). */
function warBuckets(points: { t: number }[], wars: WarBand[]) {
  const ts = points.map((p) => p.t);
  const bucketOf = (t: number) => {
    let hit = ts[0] ?? t;
    for (const x of ts) if (x <= t) hit = x;
    return hit;
  };
  const first = ts[0] ?? 0;
  const bands = wars
    .filter((w) => w.end >= first)
    .map((w) => ({ ...w, x1: bucketOf(Math.max(w.start, first)), x2: bucketOf(w.end) }));
  const atWar = new Map<number, number>();
  for (const b of bands)
    for (const t of ts) if (t >= b.x1 && t <= b.x2) atWar.set(t, (atWar.get(t) ?? 0) + b.wars);
  return { bands, atWar };
}

/**
 * Members over time (reconstructed from histories) with the official daily count, and
 * joins (up) / leaves (down) per bucket underneath on its own axis. Without `all`, the all-time
 * series is fetched from `allUrl` when picked: a big corporation has hundreds of thousands of stints.
 */
export function MembershipChart({
  all: allGiven,
  allUrl,
  year,
  unit = "members",
  inLabel = "Joined",
  outLabel = "Left",
  wars = [],
}: {
  all?: MembershipData;
  allUrl?: string;
  year: MembershipData;
  unit?: string;
  inLabel?: string;
  outLabel?: string;
  /** War periods to shade (corporations). */
  wars?: WarBand[];
}) {
  const [range, setRange] = useState<Range>("year");
  const [fetched, setFetched] = useState<MembershipData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const all = allGiven ?? fetched;

  useEffect(() => {
    if (range !== "all" || all || !allUrl) return;
    let live = true;
    setError(null);
    fetch(allUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as MembershipData;
        if (live) setFetched(json);
      })
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [range, all, allUrl]);

  const pending = range === "all" && !all;
  const data = range === "all" && all ? all : year;
  const g = data.granularity;
  // Official counts are daily; attach each to its bucket (last value wins).
  const official = new Map<number, number>();
  for (const s of data.snapshots) {
    const p = [...data.points].reverse().find((x) => x.t <= s.t);
    if (p) official.set(p.t, s.members);
  }
  const rows = data.points.map((p: MembershipPoint) => ({
    ...p,
    leftNeg: -p.left,
    official: official.get(p.t) ?? null,
  }));
  const hasOfficial = official.size >= 2;
  const { bands, atWar } = warBuckets(rows, wars);
  const warRow = (t: number) => {
    const n = atWar.get(t);
    return n ? [{ color: WAR_FILL, label: "At war", value: n === 1 ? "1 war" : `${n} wars` }] : [];
  };
  const shade = (key: string) =>
    bands.map((b) => (
      <ReferenceArea
        key={`${key}${b.start}`}
        x1={b.x1}
        x2={b.x2}
        fill={WAR_FILL}
        fillOpacity={WAR_OPACITY}
        stroke="none"
        ifOverflow="hidden"
      />
    ));

  if (rows.length === 0)
    return (
      <EmptyState title="No membership history yet">
        It is rebuilt from the employment histories of known members, and the official count is recorded
        daily.
      </EmptyState>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <Segmented<Range>
          value={range}
          onChange={setRange}
          options={[
            { value: "year", label: "12 months" },
            { value: "all", label: "All time" },
          ]}
        />
        <LegendItem color={SERIES.in} label={`Tracked ${unit}`} line />
        {hasOfficial && <LegendItem color={SERIES.third} label={`Official ${unit}`} line />}
        {bands.length > 0 && (
          <LegendItem color="color-mix(in oklab, var(--destructive) 35%, transparent)" label="At war" />
        )}
      </div>
      {pending ? (
        <p className="flex h-56 items-center justify-center gap-2 text-sm text-muted-foreground">
          {error ? (
            <span className="text-red-700 dark:text-red-400">Failed to load: {error}</span>
          ) : (
            <>
              <LoaderCircleIcon className="size-4 animate-spin text-primary" />
              Reading every employment record…
            </>
          )}
        </p>
      ) : (
        <>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
              <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="t"
                  {...axisProps}
                  tickFormatter={(t: number) => fmtTick(t, g)}
                  minTickGap={40}
                />
                <YAxis {...axisProps} allowDecimals={false} width={48} />
                {shade("a")}
                <Tooltip
                  cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                    if (!active || !p) return null;
                    return (
                      <TooltipBox
                        title={fmtBucket(p.t, g)}
                        rows={[
                          {
                            color: SERIES.in,
                            label: `Tracked ${unit}`,
                            value: p.active.toLocaleString("en-US"),
                          },
                          ...(p.official !== null
                            ? [
                                {
                                  color: SERIES.third,
                                  label: `Official ${unit}`,
                                  value: p.official.toLocaleString("en-US"),
                                },
                              ]
                            : []),
                          { label: inLabel, value: `+${p.joined}` },
                          { label: outLabel, value: `−${p.left}` },
                          ...warRow(p.t),
                        ]}
                      />
                    );
                  }}
                />
                <Area
                  type="linear"
                  dataKey="active"
                  stroke={SERIES.in}
                  strokeWidth={2}
                  fill={SERIES.in}
                  fillOpacity={0.12}
                  isAnimationActive={false}
                />
                {hasOfficial && (
                  <Line
                    type="linear"
                    dataKey="official"
                    stroke={SERIES.third}
                    strokeWidth={2}
                    dot={false}
                    connectNulls
                    isAnimationActive={false}
                  />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <LegendItem color={SERIES.in} label={`${inLabel} per ${g}`} />
            <LegendItem color={SERIES.out} label={`${outLabel} per ${g}`} />
          </div>
          <div className="h-40">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
              <BarChart
                data={rows}
                stackOffset="sign"
                margin={{ top: 4, right: 8, bottom: 0, left: -8 }}
                barCategoryGap={1}
              >
                <CartesianGrid vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="t"
                  {...axisProps}
                  tickFormatter={(t: number) => fmtTick(t, g)}
                  minTickGap={40}
                />
                <YAxis
                  {...axisProps}
                  allowDecimals={false}
                  width={48}
                  tickFormatter={(v: number) => String(Math.abs(v))}
                />
                {shade("b")}
                <ReferenceLine y={0} stroke="var(--border)" />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.6 }}
                  content={({ active, payload }) => {
                    const p = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                    if (!active || !p) return null;
                    return (
                      <TooltipBox
                        title={fmtBucket(p.t, g)}
                        rows={[
                          { color: SERIES.in, label: inLabel, value: p.joined },
                          { color: SERIES.out, label: outLabel, value: p.left },
                          ...warRow(p.t),
                        ]}
                      />
                    );
                  }}
                />
                <Bar
                  dataKey="joined"
                  stackId="s"
                  fill={SERIES.in}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={16}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="leftNeg"
                  stackId="s"
                  fill={SERIES.out}
                  radius={[3, 3, 0, 0]}
                  maxBarSize={16}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}
