"use client";

import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { Delta } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MemberCorp } from "@/lib/data/alliances";
import { fmtDate, fmtDuration, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Member corporations of an alliance. A client component on purpose: the server sends the rows as
 * plain data (~150 bytes each) instead of rendered markup (~2 KB each), which kept a big
 * alliance's page at 2 MB even with the tables in closed tabs.
 */
export function AllianceCorpTable({
  rows,
  now,
  mode,
  total,
}: {
  rows: MemberCorp[];
  now: number;
  mode: "current" | "history";
  total?: number;
}) {
  return (
    <Card className="py-0">
      <CardContent className="px-0">
        {rows.length === 0 ? (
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
      </CardContent>
    </Card>
  );
}
