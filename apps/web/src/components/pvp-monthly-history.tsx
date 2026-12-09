"use client";

import type { PvpMonth } from "@evetrace/analysis";
import { type ReactNode, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtIsk, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import { zkillMonthUrl } from "@/lib/zkill";

const KILL = "text-emerald-700 dark:text-emerald-400";
const LOSS = "text-red-700 dark:text-red-400";
const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/**
 * zKillboard's month by month record, newest first, with a year range slider: a pilot active for
 * fifteen years has well over a hundred rows.
 */
export function MonthlyHistory({ months: all, characterId }: { months: PvpMonth[]; characterId: number }) {
  const first = Number(all[0]?.month.slice(0, 4) ?? 0);
  const last = Number(all.at(-1)?.month.slice(0, 4) ?? 0);
  const [range, setRange] = useState<[number, number]>([first, last]);
  // A different pilot (or new data) brings another span: start with all of it again.
  const [span, setSpan] = useState(`${first}-${last}`);
  if (span !== `${first}-${last}`) {
    setSpan(`${first}-${last}`);
    setRange([first, last]);
  }
  if (all.length === 0) return null;
  const [from, to] = range;
  const months = all
    .filter((m) => {
      const y = Number(m.month.slice(0, 4));
      return y >= from && y <= to;
    })
    .reverse();
  const totals = months.reduce((t, m) => ({ d: t.d + m.shipsDestroyed, l: t.l + m.shipsLost }), {
    d: 0,
    l: 0,
  });
  const entity = { kind: "character" as const, id: characterId };
  let year = "";
  return (
    <Card className="gap-0 pb-0">
      <CardHeader className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 pb-4">
        <div>
          <CardTitle className="text-base">Monthly history</CardTitle>
          <CardDescription>
            Every month with a kill or loss, newest first. Click a month for zKillboard.
          </CardDescription>
        </div>
        {first < last && (
          <div className="w-full space-y-2 sm:w-72" data-ui="year-range">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="font-medium tabular-nums">{from === to ? from : `${from} – ${to}`}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                <span className={KILL}>{fmtNum(totals.d)}</span> /{" "}
                <span className={LOSS}>{fmtNum(totals.l)}</span> in {fmtNum(months.length)} month
                {months.length === 1 ? "" : "s"}
              </span>
            </div>
            <Slider
              min={first}
              max={last}
              step={1}
              minStepsBetweenThumbs={0}
              value={range}
              onValueChange={(v) => setRange([v[0] ?? first, v[1] ?? last])}
              aria-label="Years shown"
            />
            <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
              <span>{first}</span>
              <span>{last}</span>
            </div>
          </div>
        )}
      </CardHeader>
      <CardContent className="max-h-[32rem] overflow-auto px-0">
        <Table>
          <TableHeader className="sticky top-0 bg-card">
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Kills</TableHead>
              <TableHead className="text-right">Points</TableHead>
              <TableHead className="text-right">ISK</TableHead>
              <TableHead className="text-right">Losses</TableHead>
              <TableHead className="text-right">Points</TableHead>
              <TableHead className="text-right">ISK</TableHead>
              <TableHead className="text-right">Efficiency</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {months.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-6 text-center text-muted-foreground">
                  No kills or losses in {from === to ? from : `${from} – ${to}`}.
                </TableCell>
              </TableRow>
            )}
            {months.flatMap((m) => {
              const [y, mo] = m.month.split("-");
              const rows: ReactNode[] = [];
              if (y !== year) {
                year = y ?? "";
                rows.push(
                  <TableRow key={`y${y}`} className="bg-muted/40 hover:bg-muted/40">
                    <TableCell colSpan={8} className="py-1 font-medium">
                      {y}
                    </TableCell>
                  </TableRow>,
                );
              }
              const eff = share(m.iskDestroyed, m.iskDestroyed + m.iskLost);
              rows.push(
                <TableRow key={m.month}>
                  <TableCell>
                    <a
                      href={zkillMonthUrl(entity, Number(y), Number(mo))}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                    >
                      {new Date(Date.UTC(Number(y), Number(mo) - 1, 1)).toLocaleString("en-US", {
                        month: "long",
                        timeZone: "UTC",
                      })}
                    </a>
                  </TableCell>
                  <TableCell className={cn("text-right", KILL)}>{fmtNum(m.shipsDestroyed)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">
                    {fmtNum(m.pointsDestroyed)}
                  </TableCell>
                  <TableCell className="text-right">{fmtIsk(m.iskDestroyed)}</TableCell>
                  <TableCell className={cn("text-right", LOSS)}>{fmtNum(m.shipsLost)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">{fmtNum(m.pointsLost)}</TableCell>
                  <TableCell className="text-right">{fmtIsk(m.iskLost)}</TableCell>
                  <TableCell className="text-right">{(eff * 100).toFixed(1)}%</TableCell>
                </TableRow>,
              );
              return rows;
            })}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
