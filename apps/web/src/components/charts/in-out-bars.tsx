"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { EmptyState } from "@/components/empty-state";
import { type ZkillEntity, zkillMonthUrlFromLabel } from "@/lib/zkill";
import { axisProps, LegendItem, SERIES, TooltipBox } from "./chart-bits";

/**
 * Two opposing counts per period on one axis: "in" above the baseline, "out" below.
 * With `zkill` the labels are "YYYY-MM" months and a click opens kills / losses of that month on zKillboard.
 */
export function InOutBars({
  data,
  inLabel,
  outLabel,
  height = 180,
  zkill,
}: {
  data: { label: string; in: number; out: number }[];
  inLabel: string;
  outLabel: string;
  height?: number;
  zkill?: ZkillEntity;
}) {
  if (data.length === 0) return <EmptyState title="No killmails on record yet" />;
  const rows = data.map((d) => ({ ...d, outNeg: -d.out }));
  const open = (side: "kills" | "losses") =>
    zkill
      ? (bar: { payload?: unknown }) => {
          const label = (bar.payload as (typeof rows)[number] | undefined)?.label;
          const url = label && zkillMonthUrlFromLabel(zkill, label, side);
          if (url) window.open(url, "_blank", "noopener,noreferrer");
        }
      : undefined;
  return (
    <div className="space-y-2">
      <div className="flex gap-4">
        <LegendItem color={SERIES.in} label={inLabel} />
        <LegendItem color={SERIES.out} label={outLabel} />
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
          <BarChart
            data={rows}
            stackOffset="sign"
            margin={{ top: 4, right: 8, bottom: 0, left: -8 }}
            barCategoryGap={2}
          >
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" {...axisProps} minTickGap={24} />
            <YAxis
              {...axisProps}
              allowDecimals={false}
              width={44}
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
                    title={p.label}
                    rows={[
                      { color: SERIES.in, label: inLabel, value: p.in },
                      { color: SERIES.out, label: outLabel, value: p.out },
                    ]}
                    footer={zkill ? "Click a bar to open it on zKillboard" : undefined}
                  />
                );
              }}
            />
            <Bar
              dataKey="in"
              stackId="s"
              fill={SERIES.in}
              onClick={open("kills")}
              cursor={zkill ? "pointer" : undefined}
              radius={[3, 3, 0, 0]}
              maxBarSize={18}
              isAnimationActive={false}
            />
            <Bar
              dataKey="outNeg"
              stackId="s"
              fill={SERIES.out}
              onClick={open("losses")}
              cursor={zkill ? "pointer" : undefined}
              radius={[3, 3, 0, 0]}
              maxBarSize={18}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
