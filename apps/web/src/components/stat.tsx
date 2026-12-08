import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Compact label/value pair used in entity headers. */
export function Stat({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="truncate text-lg font-medium tabular-nums">{children}</div>
    </div>
  );
}

/** A filled figure tile: the number large, the label under it. */
export function StatCard({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col justify-between gap-3 rounded-lg bg-card p-4", className)}>
      <div className="text-3xl font-medium tracking-tight tabular-nums">{value}</div>
      <div>
        <div className="text-sm text-muted-foreground">{label}</div>
        {hint && <div className="mt-0.5 text-sm text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
}

/** Coloured +/- number. */
export function Delta({ value, className }: { value: number | null | undefined; className?: string }) {
  const v = value ?? 0;
  return (
    <span
      className={cn(
        "tabular-nums",
        v > 0
          ? "text-emerald-700 dark:text-emerald-400"
          : v < 0
            ? "text-red-700 dark:text-red-400"
            : "text-muted-foreground",
        className,
      )}
    >
      {v > 0 ? `+${v.toLocaleString("en-US")}` : v === 0 ? "±0" : v.toLocaleString("en-US")}
    </span>
  );
}
