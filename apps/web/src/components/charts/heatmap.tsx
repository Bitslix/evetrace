"use client";

import { useState } from "react";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const HOURS = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));

/** Sequential single-hue fill: share of the max, mixed in OKLab between the ramp ends. */
function cellColor(v: number, max: number): string {
  if (v === 0 || max === 0) return "var(--muted)";
  const pct = Math.round(15 + (v / max) * 85);
  return `color-mix(in oklab, var(--seq-hi) ${pct}%, var(--seq-lo))`;
}

/** Weekday × hour (UTC) activity heatmap with hover readout. */
export function Heatmap({ heat, unit = "killmails" }: { heat: number[][]; unit?: string }) {
  const [hover, setHover] = useState<{ d: number; h: number } | null>(null);
  const max = Math.max(0, ...heat.flat());
  const total = heat.flat().reduce((s, v) => s + v, 0);
  const hv = hover ? (heat[hover.d]?.[hover.h] ?? 0) : null;

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <div className="grid min-w-[440px] grid-cols-[2.5rem_repeat(24,minmax(0,1fr))] gap-[2px]">
          <div />
          {HOURS.map((label, h) => (
            <div key={label} className="text-center tabular-nums text-[10px] text-muted-foreground">
              {h % 3 === 0 ? label : ""}
            </div>
          ))}
          {heat.map((row, d) => (
            <div key={DAYS[d]} className="contents">
              <div className="pr-1 text-right text-[11px] leading-6 text-muted-foreground">{DAYS[d]}</div>
              {row.map((v, h) => (
                // Buttons so keyboard focus gives the same readout as hover.
                <button
                  type="button"
                  key={`${DAYS[d]}-${HOURS[h]}`}
                  onMouseEnter={() => setHover({ d, h })}
                  onFocus={() => setHover({ d, h })}
                  onMouseLeave={() => setHover(null)}
                  onBlur={() => setHover(null)}
                  className="h-6 rounded-[3px] outline-offset-1 hover:outline hover:outline-2 hover:outline-foreground/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-foreground"
                  style={{ background: cellColor(v, max) }}
                  title={`${DAYS[d]} ${String(h).padStart(2, "0")}:00 UTC – ${v} ${unit}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-h-4 tabular-nums">
          {hover && hv !== null
            ? `${DAYS[hover.d]} ${String(hover.h).padStart(2, "0")}:00–${String(hover.h).padStart(2, "0")}:59 UTC · ${hv} ${unit}`
            : `${total.toLocaleString("en-US")} ${unit} · hours in UTC`}
        </span>
        <span className="flex items-center gap-1.5">
          0
          <span
            className="inline-block h-2 w-24 rounded-full"
            style={{
              background:
                "linear-gradient(to right, var(--seq-lo), var(--seq-hi))" /* taste-skill-ignore: sequential colour legend */,
            }}
          />
          {max.toLocaleString("en-US")}
        </span>
      </div>
    </div>
  );
}
