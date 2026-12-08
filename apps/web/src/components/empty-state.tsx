import { type ReactNode, useId } from "react";
import { cn } from "@/lib/utils";

/**
 * A probe scan that has not found anything yet: dashed probe orbit, four scan probes, the targeting
 * brackets of an empty overview and a slow sweep. Lines follow the text colour, accents the theme
 * colour, so it sits on any card in light and dark mode. The sweep stops for reduced motion.
 */
export function ScanIcon({ className }: { className?: string }) {
  // Unique per icon: a gradient referenced from inside a hidden tab can fail to paint elsewhere.
  const sweep = `scan-sweep-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 96 96" fill="none" aria-hidden className={cn("text-muted-foreground", className)}>
      <defs>
        <linearGradient id={sweep} x1="48" y1="48" x2="48" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--primary)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--primary)" stopOpacity="0.45" />
        </linearGradient>
      </defs>
      {/* probe orbit and inner range ring */}
      <circle cx="48" cy="48" r="38" stroke="currentColor" strokeOpacity="0.45" strokeDasharray="2 5" />
      <circle cx="48" cy="48" r="24" stroke="currentColor" strokeOpacity="0.25" />
      {/* sweep */}
      <g
        className="animate-[spin_6s_linear_infinite] motion-reduce:animate-none"
        style={{ transformOrigin: "48px 48px" }}
      >
        <path d="M48 48 L48 10 A38 38 0 0 1 74.9 21.1 Z" fill={`url(#${sweep})`} />
        <line x1="48" y1="48" x2="48" y2="10" stroke="var(--primary)" strokeOpacity="0.8" />
      </g>
      {/* scan probes on the orbit */}
      {[
        [48, 10],
        [86, 48],
        [48, 86],
        [10, 48],
      ].map(([x, y]) => (
        <rect
          key={`${x}-${y}`}
          x={x - 2.5}
          y={y - 2.5}
          width="5"
          height="5"
          rx="1"
          transform={`rotate(45 ${x} ${y})`}
          fill="var(--primary)"
        />
      ))}
      {/* empty targeting brackets */}
      <path
        d="M38 42 V38 H42 M54 38 H58 V42 M58 54 V58 H54 M42 58 H38 V54"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="48" r="1.5" fill="currentColor" />
    </svg>
  );
}

/** Placeholder for a list, chart or panel with nothing in it yet. */
export function EmptyState({
  title = "Nothing on scan yet",
  children,
  size = "md",
  className,
}: {
  title?: string;
  /** One or two sentences: why it is empty and when it fills. */
  children?: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center",
        size === "lg" ? "gap-4 px-6 py-12" : size === "md" ? "gap-3 px-6 py-10" : "gap-2 px-4 py-6",
        className,
      )}
    >
      <ScanIcon className={size === "lg" ? "size-44" : size === "md" ? "size-24" : "size-16"} />
      <p className={cn("font-medium", size === "lg" ? "text-xl" : size === "md" ? "text-base" : "text-sm")}>
        {title}
      </p>
      {children && (
        <p
          className={cn(
            "max-w-[46ch] text-muted-foreground",
            size === "lg" ? "text-base" : size === "md" ? "text-sm" : "text-xs",
          )}
        >
          {children}
        </p>
      )}
    </div>
  );
}
