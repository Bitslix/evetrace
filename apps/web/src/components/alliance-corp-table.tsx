"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { Delta } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AllianceCorpList, MemberCorp } from "@/lib/data/alliances";
import { fmtDate, fmtDuration, fmtNum } from "@/lib/format";
import { useEndlessScroll } from "@/lib/use-endless-scroll";
import { cn } from "@/lib/utils";

/** Rows per request; matches ALLIANCE_CORP_PAGE_SIZE on the server. */
const PAGE_SIZE = 100;

interface Loaded {
  rows: MemberCorp[];
  page: number;
  done: boolean;
}

/** What each list has loaded, so switching tabs and back keeps the scrolled-in rows. */
const kept = new Map<string, Loaded>();

/**
 * Corporations of an alliance (current, joined or departed), 100 at a time via
 * /api/v2/alliance/[id]/corporations: the next page loads while the end of the table is still a
 * screen away. A client component on purpose: the server sends rows as plain data (~150 bytes
 * each) instead of rendered markup (~2 KB each). Without `initialRows` the first page is fetched
 * when the table mounts, i.e. when its tab is opened.
 */
export function AllianceCorpTable({
  allianceId,
  list,
  count,
  initialRows,
  now,
  total,
}: {
  allianceId: number;
  list: AllianceCorpList;
  /** How many rows the list has in all. */
  count: number;
  initialRows?: MemberCorp[];
  now: number;
  /** Alliance member count, for the share bar of the current list. */
  total?: number;
}) {
  // `now` is the server render time: a fresh page view starts over instead of reusing old rows.
  const key = `${allianceId}:${list}:${now}`;
  const [state, setState] = useState<Loaded>(
    () =>
      kept.get(key) ??
      (initialRows
        ? { rows: initialRows, page: 1, done: initialRows.length < PAGE_SIZE }
        : { rows: [], page: 0, done: count === 0 }),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current || state.done) return;
    inFlight.current = true;
    setLoading(true);
    setError(null);
    try {
      const page = state.page + 1;
      const params = new URLSearchParams({ list, page: String(page) });
      const res = await fetch(`/api/v2/alliance/${allianceId}/corporations?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { rows: MemberCorp[] };
      const next = { rows: [...state.rows, ...json.rows], page, done: json.rows.length < PAGE_SIZE };
      kept.set(key, next);
      setState(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [allianceId, key, list, state]);

  const sentinel = useEndlessScroll(load, !state.done && !loading && !error);
  const mode = list === "current" ? "current" : "history";
  const rows = state.rows;

  return (
    <Card className="py-0">
      <CardContent className="px-0">
        {rows.length === 0 && state.done ? (
          <div className="py-12 text-center text-sm text-muted-foreground">No corporations known.</div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Corporation</TableHead>
                <TableHead className="text-right">Members</TableHead>
                {mode === "current" && <TableHead className="w-40">Share</TableHead>}
                <TableHead className="text-right">Δ 7d</TableHead>
                <TableHead className="text-right">Avg sec</TableHead>
                <TableHead>Joined</TableHead>
                {mode === "history" && <TableHead>Left</TableHead>}
                <TableHead className="text-right">Duration</TableHead>
                <TableHead className="pr-4 text-right">Last activity</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={`${c.id}-${c.start_date}`} className={cn(c.is_closed && "opacity-50")}>
                  <TableCell className="max-w-72 pl-4">
                    <EntityLink kind="corporation" id={c.id} name={c.name} ticker={c.ticker} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{fmtNum(c.members)}</TableCell>
                  {mode === "current" && (
                    <TableCell>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${total ? Math.min(100, ((c.members ?? 0) / total) * 100) : 0}%` }}
                        />
                      </div>
                    </TableCell>
                  )}
                  <TableCell className="text-right">
                    <Delta value={c.delta_7d} />
                  </TableCell>
                  <TableCell className="text-right">
                    <SecStatus value={c.avg_sec_status} />
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">{fmtDate(c.start_date)}</TableCell>
                  {mode === "history" && (
                    <TableCell className="text-xs tabular-nums">
                      {c.end_date ? fmtDate(c.end_date) : <span className="text-primary">current</span>}
                    </TableCell>
                  )}
                  <TableCell className="text-right text-xs tabular-nums">
                    {c.start_date ? fmtDuration((c.end_date ?? now) - c.start_date) : "–"}
                  </TableCell>
                  <TableCell className="pr-4 text-right text-xs tabular-nums">
                    {c.last_activity ? (
                      <TimeAgo ts={c.last_activity} />
                    ) : (
                      <span className="text-muted-foreground">none seen</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <div ref={sentinel} className="flex min-h-4 items-center justify-center gap-3 py-3">
          {loading && <LoaderCircleIcon className="size-4 animate-spin text-primary" aria-label="Loading" />}
          {error && (
            <>
              <span className="text-sm text-red-700 dark:text-red-400">Failed to load: {error}</span>
              <Button variant="outline" size="sm" onClick={() => void load()}>
                Retry
              </Button>
            </>
          )}
          {!loading && !error && rows.length > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {state.done ? `All ${fmtNum(rows.length)}` : `${fmtNum(rows.length)} of ${fmtNum(count)}`}
            </span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
