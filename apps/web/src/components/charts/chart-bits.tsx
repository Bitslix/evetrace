import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Series roles → CSS variables defined in globals.css (validated palette). */
export const SERIES = {
  in: "var(--series-1)",
  out: "var(--series-2)",
  third: "var(--series-3)",
} as const;

/** Shared recharts axis styling: recessive hairlines, muted ticks. */
export const axisProps = {
  tick: { fill: "var(--muted-foreground)", fontSize: 11 },
  tickLine: false,
  axisLine: { stroke: "var(--border)" },
} as const;

export function LegendItem({
  color,
  label,
  line = false,
}: {
  color: string;
  label: ReactNode;
  line?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span
        className={cn("inline-block shrink-0", line ? "h-0.5 w-3 rounded-full" : "size-2.5 rounded-sm")}
        style={{ background: color }}
      />
      {label}
    </span>
  );
}

export function TooltipBox({
  title,
  rows,
  footer,
}: {
  title: ReactNode;
  rows: { color?: string; label: string; value: ReactNode }[];
  footer?: ReactNode;
}) {
  return (
    <div className="min-w-36 rounded-md border bg-popover px-3 py-2 text-xs">
      <div className="mb-1 font-medium text-foreground">{title}</div>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.color && <span className="size-2 rounded-sm" style={{ background: r.color }} />}
            {r.label}
          </span>
          <span className="tabular-nums text-foreground">{r.value}</span>
        </div>
      ))}
      {footer && <div className="mt-1.5 text-muted-foreground">{footer}</div>}
    </div>
  );
}

/** Small segmented control used above charts (time range etc.). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex rounded-md border p-0.5 text-xs">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded px-2 py-1 transition-colors",
            o.value === value
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
const dayFmt = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "UTC",
});

export function fmtBucket(t: number, g: "day" | "week" | "month"): string {
  const d = new Date(t * 1000);
  if (g === "month") return monthFmt.format(d);
  return g === "week" ? `Week of ${dayFmt.format(d)}` : dayFmt.format(d);
}

export function fmtTick(t: number, g: "day" | "week" | "month"): string {
  const d = new Date(t * 1000);
  if (g === "month") return `${d.getUTCFullYear()}`;
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCFullYear()).slice(2)}`;
}
