"use client";

import { useState } from "react";
import { EntityLink } from "@/components/entity/entity-link";
import type { NamePending } from "@/components/entity/pending-name";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { HistoryStint } from "@/lib/data/characters";
import { fmtDate, fmtDateTime, fmtDuration } from "@/lib/format";

const DAY = 86_400;
/** An NPC stint shorter than this between two other stints is a stopover, not a stay. */
export const STOPOVER_MAX = 7 * DAY;

export interface HistoryRow {
  stint: HistoryStint;
  /** NPC stopovers folded into this row: where the pilot waited before joining it. */
  via: HistoryStint[];
}

/**
 * Folds short NPC stints between two other stints (leaving a corp drops a pilot into their NPC
 * corp for a few hours) into the row of the corporation joined next. The first stint (where the
 * character started) and the current one always stay.
 */
export function foldStopovers(history: HistoryStint[]): { rows: HistoryRow[]; folded: number } {
  const rows: HistoryRow[] = [];
  let pending: HistoryStint[] = [];
  let folded = 0;
  // history is newest first: walk oldest → newest so stopovers attach to the next corp joined.
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i] as HistoryStint;
    const isStopover =
      h.is_npc && h.end_date !== null && i < history.length - 1 && h.end_date - h.start_date < STOPOVER_MAX;
    if (isStopover && i > 0) {
      pending.push(h);
      folded++;
      continue;
    }
    rows.push({ stint: h, via: pending });
    pending = [];
  }
  return { rows: rows.reverse(), folded };
}

export function CorpHistoryTable({
  history,
  now,
  pending,
  names,
}: {
  history: HistoryStint[];
  now: number;
  pending: boolean;
  /** For corps and alliances not named yet: what their tooltip says. */
  names?: NamePending;
}) {
  const [showAll, setShowAll] = useState(false);
  if (history.length === 0)
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        {pending ? "Employment history is being fetched…" : "No employment history known."}
      </div>
    );
  const { rows: foldedRows, folded } = foldStopovers(history);
  const rows: HistoryRow[] = showAll ? history.map((stint) => ({ stint, via: [] })) : foldedRows;

  return (
    <div>
      {folded > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-sm text-muted-foreground">
          <span>
            {showAll
              ? `Showing all ${history.length} records.`
              : `${folded} NPC stopover${folded === 1 ? "" : "s"} under 7 days folded into the corp joined next.`}
          </span>
          <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)} data-ui="stopover-toggle">
            {showAll ? "Fold stopovers" : "Show all records"}
          </Button>
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Corporation</TableHead>
            <TableHead>Alliance during stay</TableHead>
            <TableHead>Joined</TableHead>
            <TableHead>Left</TableHead>
            <TableHead className="pr-4 text-right">Duration</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ stint: h, via }) => {
            const dur = (h.end_date ?? now) - h.start_date;
            const short = !h.is_npc && h.end_date !== null && dur < 7 * DAY;
            return (
              <TableRow key={h.record_id} className={h.end_date ? undefined : "bg-primary/5"}>
                <TableCell className="max-w-72 pl-4">
                  <div className="flex items-center gap-2">
                    <EntityLink
                      kind="corporation"
                      id={h.corporation_id}
                      name={h.corp_name}
                      ticker={h.corp_ticker}
                      pending={names}
                    />
                    {h.is_npc ? (
                      <Badge variant="secondary" className="text-[10px]">
                        NPC
                      </Badge>
                    ) : null}
                    {h.is_closed ? (
                      <Badge variant="outline" className="text-[10px] text-muted-foreground">
                        closed
                      </Badge>
                    ) : null}
                  </div>
                  {via.length > 0 && (
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 pl-7 text-xs text-muted-foreground">
                      via
                      {via.map((v, k) => (
                        <span
                          key={v.record_id}
                          className="inline-flex items-center gap-1"
                          title={`${fmtDateTime(v.start_date)} → ${fmtDateTime(v.end_date)}`}
                        >
                          <EntityLink
                            kind="corporation"
                            id={v.corporation_id}
                            name={v.corp_name}
                            pending={names}
                            image={false}
                            className="text-muted-foreground"
                          />
                          <span className="tabular-nums">
                            ({fmtDuration((v.end_date ?? now) - v.start_date)})
                          </span>
                          {k < via.length - 1 && "·"}
                        </span>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell className="max-w-64">
                  <div className="flex flex-col gap-1">
                    {h.alliances.length === 0 && <span className="text-muted-foreground">–</span>}
                    {h.alliances.slice(0, 3).map((a) => (
                      <EntityLink
                        key={a.id}
                        kind="alliance"
                        id={a.id}
                        name={a.name}
                        size={16}
                        pending={names}
                      />
                    ))}
                    {h.alliances.length > 3 && (
                      <span className="text-xs text-muted-foreground">+{h.alliances.length - 3} more</span>
                    )}
                  </div>
                </TableCell>
                <TableCell className="text-xs tabular-nums" title={fmtDateTime(h.start_date)}>
                  {fmtDate(h.start_date)}
                </TableCell>
                <TableCell className="text-xs tabular-nums" title={fmtDateTime(h.end_date)}>
                  {h.end_date ? fmtDate(h.end_date) : <span className="text-primary">current</span>}
                </TableCell>
                <TableCell className="pr-4 text-right text-xs tabular-nums">
                  <span className={short ? "text-amber-500" : undefined}>{fmtDuration(dur)}</span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
