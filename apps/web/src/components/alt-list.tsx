import { ALT_MIN_SCORE, ALT_WEAK_SCORE, altLevel, altListed, type Signal } from "@evetrace/analysis";
import { GitCompareArrowsIcon, InfoIcon, WaypointsIcon } from "lucide-react";
import Link from "next/link";
import { EntityLink } from "@/components/entity/entity-link";
import { Badge } from "@/components/ui/badge";
import type { AltCandidate, LinkedAlt } from "@/lib/data/alts";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const LEVEL = {
  "very-strong": {
    label: "very strong indication",
    className: "bg-red-500/25 font-semibold text-red-700 dark:text-red-200",
  },
  strong: { label: "strong indication", className: "bg-red-500/15 text-red-700 dark:text-red-300" },
  moderate: { label: "moderate", className: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  weak: { label: "weak", className: "bg-slate-500/10 text-slate-700 dark:text-slate-300" },
  none: { label: "no indication", className: "text-muted-foreground" },
} as const;

/**
 * Score → verdict wording; deliberately cautious. A weak score only counts with two independent
 * kinds of evidence, so pass the signals where they are known; below that nothing is claimed.
 */
export function scoreBand(score: number, signals?: Signal[]): { label: string; className: string } {
  if (signals && !altListed({ score, signals })) return LEVEL.none;
  return LEVEL[altLevel(score)];
}

/** What the scores mean; shown above the list, and while it is being scored. */
export function AltDisclaimer() {
  return (
    <div className="flex gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
      <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
      <p>
        Scores combine public signals – synchronous corp moves, time together in small corps, a set of
        characters joining the corp the other runs, creation date, shared killmails, being in the same place,
        active hours and similar, numbered or same-scheme names. They are{" "}
        <strong>indications, not proof</strong>: friends who always move and fly together look the same. From{" "}
        {ALT_MIN_SCORE} points a candidate is a moderate indication; from {ALT_WEAK_SCORE} a weak one, if it
        rests on two independent kinds of evidence. Below that nothing is listed. Flying together, the same
        place and similar hours count only as far as other evidence backs them, a similar name alone at most
        30. Expand an entry to see why it was listed.
      </p>
    </div>
  );
}

export function AltList({ mainId, candidates }: { mainId: number; candidates: AltCandidate[] }) {
  return (
    <div className="space-y-4">
      <AltDisclaimer />
      {candidates.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No candidates found. Signals get stronger as more histories and killmails are crawled.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {candidates.map((c) => {
            const b = scoreBand(c.score, c.signals);
            return (
              <li key={c.id} className="rounded-md bg-muted/40">
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
                    <div className="w-10 shrink-0 text-right tabular-nums text-lg font-semibold">
                      {c.score}
                    </div>
                    <div className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div
                        className={cn(
                          "h-full rounded-full",
                          c.score < ALT_MIN_SCORE ? "bg-muted-foreground/50" : "bg-primary",
                        )}
                        style={{ width: `${c.score}%` }}
                      />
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

/**
 * Characters listed for the main's candidates but not for the main: alts of one player form such
 * chains, and so do an alt's friends, so they carry no score of their own.
 */
export function LinkedAltList({ mainId, linked }: { mainId: number; linked: LinkedAlt[] }) {
  if (linked.length === 0) return null;
  return (
    <section className="space-y-2 pt-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <WaypointsIcon className="size-4" /> Linked through other candidates ({linked.length})
      </h3>
      <p className="text-xs text-muted-foreground">
        Listed as possible alts, at least moderately, of characters listed above at least moderately, but not
        on their own signals with this one. One player&apos;s alts form such chains; so do the friends of an
        alt, so a link through one candidate says less than a direct one, and several paths more.
      </p>
      <ul className="flex flex-col gap-1">
        {linked.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-muted/25 px-4 py-2.5"
          >
            <div className="min-w-48 flex-1">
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
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
              via
              {c.via.map((v) => (
                <Badge key={v.id} variant="secondary" className="gap-1 text-[11px] font-normal">
                  <EntityLink kind="character" id={v.id} name={v.name} size={14} />
                  <span className="tabular-nums">
                    {v.toMain} → {v.toLinked}
                  </span>
                </Badge>
              ))}
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">direct {c.direct}</span>
            <Link
              href={`/compare?ids=${[mainId, ...c.via.slice(0, 2).map((v) => v.id), c.id].join(",")}`}
              className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              title="Compare all of them side by side"
            >
              <GitCompareArrowsIcon className="size-3.5" /> Compare
            </Link>
          </li>
        ))}
      </ul>
    </section>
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
