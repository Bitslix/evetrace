"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisProps, LegendItem, TooltipBox } from "@/components/charts/chart-bits";
import { charColor } from "./colors";

/** Share of each character's killmails per UTC hour – same-shaped curves suggest one player. */
export function HourProfile({
  chars,
}: {
  chars: { id: number; name: string | null; hours: number[]; killmails: number }[];
}) {
  const withData = chars.map((c, i) => ({ ...c, color: charColor(i), key: `c${c.id}` }));
  const rows = Array.from({ length: 24 }, (_, h) => {
    const row: Record<string, number | null> = { h };
    for (const c of withData) row[c.key] = c.killmails ? ((c.hours[h] ?? 0) / c.killmails) * 100 : null;
    return row;
  });
  if (withData.every((c) => !c.killmails))
    return (
      <p className="py-10 text-center text-sm text-muted-foreground">
        No killmail activity recorded for these characters.
      </p>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-4">
        {withData.map((c) => (
          <LegendItem
            key={c.id}
            line
            color={c.color}
            label={
              <>
                {c.name ?? `#${c.id}`}
                <span className="ml-1 opacity-70">({c.killmails} mails)</span>
              </>
            }
          />
        ))}
      </div>
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 640, height: 240 }}>
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.5} />
            <XAxis
              dataKey="h"
              {...axisProps}
              tickFormatter={(h: number) => `${String(h).padStart(2, "0")}`}
              interval={2}
            />
            <YAxis {...axisProps} tickFormatter={(v: number) => `${Math.round(v)}%`} width={44} />
            <Tooltip
              cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
              content={({ active, label }) =>
                active ? (
                  <TooltipBox
                    title={`${String(label).padStart(2, "0")}:00–${String(label).padStart(2, "0")}:59 UTC`}
                    rows={withData.map((c) => {
                      const v = rows[Number(label)]?.[c.key];
                      return {
                        color: c.color,
                        label: c.name ?? `#${c.id}`,
                        value: v == null ? "–" : `${v.toFixed(1)}%`,
                      };
                    })}
                  />
                ) : null
              }
            />
            {withData.map((c) => (
              <Line
                key={c.key}
                dataKey={c.key}
                name={c.name ?? String(c.id)}
                stroke={c.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs text-muted-foreground">
        Share of each character&apos;s killmails per hour of day (UTC).
      </p>
    </div>
  );
}
