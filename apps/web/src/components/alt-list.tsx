import { ALT_MIN_SCORE, altLevel, type Signal } from "@evetrace/analysis";
import { GitCompareArrowsIcon, InfoIcon } from "lucide-react";
import Link from "next/link";
import { EntityLink } from "@/components/entity/entity-link";
import { Badge } from "@/components/ui/badge";
import type { AltCandidate } from "@/lib/data/alts";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const LEVEL = {
  "very-strong": {
    label: "very strong indication",
    className: "bg-red-500/25 font-semibold text-red-700 dark:text-red-200",
  },
  strong: { label: "strong indication", className: "bg-red-500/15 text-red-700 dark:text-red-300" },
  moderate: { label: "moderate", className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
} as const;

/** Score → verdict wording; deliberately cautious. Below ALT_MIN_SCORE nothing is claimed. */
export function scoreBand(score: number): { label: string; className: string } {
  if (score < ALT_MIN_SCORE) return { label: "no indication", className: "text-muted-foreground" };
  return LEVEL[altLevel(score)];
}

export function AltList({ mainId, candidates }: { mainId: number; candidates: AltCandidate[] }) {
  return (
    <div className="space-y-4">
      <div className="flex gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
        <p>
          Scores combine public signals – synchronous corp moves, time together in small corps, creation date,
          shared killmails, being in the same place, active hours and similar or numbered names. They are{" "}
          <strong>indications, not proof</strong>: friends who always move and fly together look the same.
          Candidates below {ALT_MIN_SCORE} points are not listed; flying together, the same place and similar
          hours alone count at most 20, a similar name alone at most 30. Expand an entry to see why it was
          listed.
        </p>
      </div>
      {candidates.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No candidates found. Signals get stronger as more histories and killmails are crawled.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {candidates.map((c) => {
            const b = scoreBand(c.score);
            return (
              <li key={c.id} className="rounded-md bg-muted/40">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
                    <div className="w-10 shrink-0 text-right tabular-nums text-lg font-semibold">
                      {c.score}
                    </div>
                    <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div className="h-full rounded-full bg-primary" style={{ width: `${c.score}%` }} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <EntityLink
                        kind="character"
                        id={c.id}
                        name={c.name}
                        size={22}
                        className={cn(c.biomassed && "line-through opacity-60")}
                      />
                      <div className="truncate text-xs text-muted-foreground">
                        {c.corpName ?? "–"} · born {fmtDateTime(c.birthday)}
                      </div>
                    </div>
                    <div className="hidden flex-wrap justify-end gap-1 md:flex">
                      {c.signals
                        .filter((s) => s.points > 0)
                        .slice(0, 3)
                        .map((s) => (
                          <Badge key={s.key} variant="secondary" className="text-[10px]">
                            {s.label}
                          </Badge>
                        ))}
                    </div>
                    <Badge variant="outline" className={cn("shrink-0", b.className)}>
                      {b.label}
                    </Badge>
                  </summary>
                  <div className="space-y-3 bg-muted/20 px-4 pt-1 pb-4 sm:pl-[8.5rem]">
                    <SignalTable signals={c.signals} note={c.note} />
                    <Link
                      href={`/compare?ids=${mainId},${c.id}`}
                      className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                    >
                      <GitCompareArrowsIcon className="size-4" /> Compare side by side
                    </Link>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function SignalTable({ signals, note }: { signals: Signal[]; note?: string }) {
  if (signals.length === 0) return <p className="text-sm text-muted-foreground">No signals.</p>;
  return (
    <>
      <table className="w-full text-sm">
        <tbody>
          {signals.map((s) => (
            <tr key={s.key} className="align-top">
              <td className="w-48 py-1 pr-3 font-medium whitespace-nowrap">{s.label}</td>
              <td className="w-28 py-1 pr-3">
                <div className="flex items-center gap-2">
                  <span className="w-9 text-right text-xs tabular-nums">
                    {s.points < 0 ? "−" : "+"}
                    {Math.abs(Math.round(s.points))}
                  </span>
                  <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        s.points < 0 ? "bg-red-500/70" : "bg-[var(--series-1)]",
                      )}
                      style={{ width: `${(Math.abs(s.points) / s.max) * 100}%` }}
                    />
                  </div>
                </div>
              </td>
              <td className="py-1 text-muted-foreground">{s.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </>
  );
}
