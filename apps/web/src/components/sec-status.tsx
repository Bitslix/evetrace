import { fmtSec, secStep } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Security status: EVE's 11-step colour ramp as a swatch, the number in text ink. */
export function SecStatus({
  value,
  className,
  range = "character",
}: {
  value: number | null | undefined;
  className?: string;
  /** "character" = -10…+10, "system" = 0.0…1.0 */
  range?: "character" | "system";
}) {
  const step = secStep(value, range);
  return (
    <span className={cn("inline-flex items-center gap-1.5 tabular-nums", className)}>
      {step !== null && (
        <span
          aria-hidden
          className="inline-block size-2.5 shrink-0 rounded-[2px]"
          style={{ backgroundColor: `var(--sec-${String(step).padStart(2, "0")})` }}
        />
      )}
      {fmtSec(value)}
    </span>
  );
}
