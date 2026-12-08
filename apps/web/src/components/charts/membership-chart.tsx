"use client";

import type { MembershipPoint } from "@evetrace/analysis";
import { useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { MembershipData } from "@/lib/data/membership";
import { axisProps, fmtBucket, fmtTick, LegendItem, SERIES, Segmented, TooltipBox } from "./chart-bits";

type Range = "all" | "year";

/**
 * Members over time (reconstructed from histories) with the official daily count, and
 * joins (up) / leaves (down) per bucket underneath on its own axis.
 */
export function MembershipChart({
  all,
  year,
  unit = "members",
  inLabel = "Joined",
  outLabel = "Left",
}: {
  all: MembershipData;
  year: MembershipData;
  unit?: string;
  inLabel?: string;
  outLabel?: string;
}) {
  const [range, setRange] = useState<Range>("year");
  const data = range === "all" ? all : year;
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

  if (rows.length === 0)
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">No membership history known yet.</p>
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
      </div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
          <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="t" {...axisProps} tickFormatter={(t: number) => fmtTick(t, g)} minTickGap={40} />
            <YAxis {...axisProps} allowDecimals={false} width={48} />
            <Tooltip
              cursor={{ stroke: "var(--muted-foreground)", strokeWidth: 1 }}
              content={({ active, payload }) => {
                const p = payload?.[0]?.payload as (typeof rows)[number] | undefined;
                if (!active || !p) return null;
                return (
                  <TooltipBox
                    title={fmtBucket(p.t, g)}
                    rows={[
                      { color: SERIES.in, label: `Tracked ${unit}`, value: p.active.toLocaleString("en-US") },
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
            <XAxis dataKey="t" {...axisProps} tickFormatter={(t: number) => fmtTick(t, g)} minTickGap={40} />
            <YAxis
              {...axisProps}
              allowDecimals={false}
              width={48}
              tickFormatter={(v: number) => String(Math.abs(v))}
            />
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
    </div>
  );
}
