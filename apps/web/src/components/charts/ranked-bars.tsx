import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";

/** Ranked horizontal bars with direct labels (values are always visible – no hover needed). */
export function RankedBars({
  rows,
  color = "var(--series-1)",
  empty = "No data yet.",
}: {
  rows: { key: string | number; label: ReactNode; value: number; sub?: ReactNode }[];
  color?: string;
  empty?: string;
}) {
  if (rows.length === 0) return <EmptyState size="sm">{empty}</EmptyState>;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.key} className="space-y-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">
              {r.label}
              {r.sub && <span className="ml-1.5 text-xs text-muted-foreground">{r.sub}</span>}
            </span>
            <span className="shrink-0 text-xs tabular-nums">{r.value.toLocaleString("en-US")}</span>
          </div>
          <div className="h-1.5 rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{ width: `${(r.value / max) * 100}%`, background: color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
