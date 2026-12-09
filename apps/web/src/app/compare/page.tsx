import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { SignalTable, scoreBand } from "@/components/alt-list";
import { charColor } from "@/components/compare/colors";
import { ComparePicker } from "@/components/compare/compare-picker";
import { CompareTimeline } from "@/components/compare/compare-timeline";
import { HourProfile } from "@/components/compare/hour-profile";
import { EntityImage } from "@/components/entity/entity-image";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { type CompareChar, type CompareData, getCompare, parseCompareIds } from "@/lib/data/compare";
import { requestRefresh } from "@/lib/data/db";
import { fmtDate, fmtDateTime, fmtDuration, fmtIsk, fmtNum } from "@/lib/format";
import { PAGE_COPY } from "@/lib/page-copy";
import { plausibleId } from "@/lib/route-id";
import { pageMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const metadata: Metadata = pageMetadata({
  title: PAGE_COPY.compare.title,
  description: PAGE_COPY.compare.text,
  path: PAGE_COPY.compare.path,
});

export default function Page({ searchParams }: PageProps<"/compare">) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Compare characters</h1>
        <p className="text-sm text-muted-foreground">
          Up to four characters side by side: alt signals, corp histories on one time axis, active hours and
          shared killmails.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <CompareView searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function CompareView({ searchParams }: { searchParams: PageProps<"/compare">["searchParams"] }) {
  const ids = parseCompareIds((await searchParams).ids);
  // Job inserts and Date.now() below must stay out of the static shell.
  await io();
  const data = await getCompare(ids);
  for (const id of data.missing) if (plausibleId("character", id)) requestRefresh("character", id);
  const now = Math.floor(Date.now() / 1000);
  return <CompareBody data={data} now={now} />;
}

function CompareBody({ data, now }: { data: CompareData; now: number }) {
  const { chars, pairs, sharedCorps, sharedKills, missing } = data;
  const index = new Map(chars.map((c, i) => [c.id, i]));
  const nameOf = (id: number) => chars.find((c) => c.id === id)?.name ?? `#${id}`;

  return (
    <div className="space-y-6">
      <ComparePicker chars={chars.map((c) => ({ id: c.id, name: c.name }))} />
      {missing.length > 0 && (
        <p className="text-sm text-amber-500">
          Not in the database yet (being fetched, reload in a moment): {missing.join(", ")}
        </p>
      )}
      {chars.length < 2 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-muted-foreground">
            Add at least two characters to compare them. Tip: the “Possible alts” tab on a character page
            links here directly.
          </CardContent>
        </Card>
      ) : (
        <>
          <div
            className={cn(
              "grid gap-4 sm:grid-cols-2",
              chars.length === 3 && "lg:grid-cols-3",
              chars.length === 4 && "lg:grid-cols-4",
            )}
          >
            {chars.map((c, i) => (
              <CharCard key={c.id} c={c} color={charColor(i)} now={now} />
            ))}
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Alt signals</h2>
            <p className="text-xs text-muted-foreground">
              Indications from public data, not proof. Friends who always move and fly together look the same.
            </p>
            <div className="grid gap-4 lg:grid-cols-2">
              {pairs
                .slice()
                .sort((a, b) => b.score - a.score)
                .map((p) => {
                  const band = scoreBand(p.score, p.signals);
                  return (
                    <Card key={`${p.a}:${p.b}`}>
                      <CardHeader className="flex flex-row items-center gap-3">
                        <PairName id={p.a} name={nameOf(p.a)} color={charColor(index.get(p.a) ?? 0)} />
                        <span className="text-muted-foreground">↔</span>
                        <PairName id={p.b} name={nameOf(p.b)} color={charColor(index.get(p.b) ?? 0)} />
                        <span className="ml-auto tabular-nums text-2xl font-semibold">{p.score}</span>
                        <Badge variant="outline" className={band.className}>
                          {band.label}
                        </Badge>
                      </CardHeader>
                      <CardContent>
                        <SignalTable signals={p.signals} note={p.note} />
                      </CardContent>
                    </Card>
                  );
                })}
            </div>
          </section>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Corporation histories</CardTitle>
            </CardHeader>
            <CardContent>
              <CompareTimeline
                rows={chars.map((c) => ({
                  id: c.id,
                  name: c.name,
                  birthday: c.birthday,
                  corps: c.timeline.corps,
                }))}
                shared={sharedCorps.map((s) => s.id)}
                now={now}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Active hours</CardTitle>
            </CardHeader>
            <CardContent>
              <HourProfile chars={chars} />
            </CardContent>
          </Card>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="pb-0">
              <CardHeader>
                <CardTitle className="text-sm">Shared player corporations ({sharedCorps.length})</CardTitle>
              </CardHeader>
              <CardContent className="px-0">
                {sharedCorps.length === 0 ? (
                  <p className="px-6 pb-6 text-sm text-muted-foreground">
                    They never shared a player corporation.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-6">Corporation</TableHead>
                        <TableHead>Stints</TableHead>
                        <TableHead className="pr-6 text-right">Together</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sharedCorps.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="max-w-56 pl-6">
                            <EntityLink
                              kind="corporation"
                              id={s.id}
                              name={s.name}
                              ticker={s.ticker}
                              size={18}
                            />
                          </TableCell>
                          <TableCell>
                            <div className="space-y-0.5">
                              {s.stints.map((st) => (
                                <div
                                  key={`${st.charId}:${st.start}`}
                                  className="flex items-center gap-1.5 text-xs"
                                >
                                  <span
                                    className="size-2 shrink-0 rounded-sm"
                                    style={{ background: charColor(index.get(st.charId) ?? 0) }}
                                  />
                                  <span className="tabular-nums" title={fmtDateTime(st.start)}>
                                    {fmtDate(st.start)} – {st.end ? fmtDate(st.end) : "now"}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </TableCell>
                          <TableCell className="pr-6 text-right text-xs tabular-nums">
                            {s.overlap > 0 ? (
                              fmtDuration(s.overlap)
                            ) : (
                              <span className="text-muted-foreground">never at once</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>

            <Card className="pb-0">
              <CardHeader>
                <CardTitle className="text-sm">
                  Shared killmails ({sharedKills.length === 50 ? "50+" : sharedKills.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="px-0">
                {sharedKills.length === 0 ? (
                  <p className="px-6 pb-6 text-sm text-muted-foreground">
                    No killmail with two or more of them on it.
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-6">Time</TableHead>
                        <TableHead>Victim</TableHead>
                        <TableHead>System</TableHead>
                        <TableHead className="pr-6">Involved</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sharedKills.map((k) => (
                        <TableRow key={k.id}>
                          <TableCell className="pl-6 text-xs tabular-nums">
                            <a
                              href={`https://zkillboard.com/kill/${k.id}/`}
                              target="_blank"
                              rel="noreferrer"
                              className="hover:text-primary hover:underline"
                              title={fmtDateTime(k.time)}
                            >
                              {fmtDate(k.time)}
                            </a>
                          </TableCell>
                          <TableCell className="max-w-48">
                            <div className="truncate text-sm">
                              {k.victimName ?? (k.victimId ? `#${k.victimId}` : "–")}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {k.ship ?? "–"} · {fmtIsk(k.value)}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            {k.system ?? "–"}{" "}
                            {k.security !== null && <SecStatus value={k.security} className="text-xs" />}
                          </TableCell>
                          <TableCell className="pr-6">
                            <div className="flex flex-wrap gap-1">
                              {k.who.map((w) => (
                                <span
                                  key={w.charId}
                                  title={`${nameOf(w.charId)}${w.victim ? " (lost the ship)" : ""}`}
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded border px-1 text-[10px]",
                                    w.victim && "bg-red-500/15 text-red-700 dark:text-red-300",
                                  )}
                                >
                                  <span
                                    className="size-2 rounded-sm"
                                    style={{ background: charColor(index.get(w.charId) ?? 0) }}
                                  />
                                  {nameOf(w.charId).split(" ")[0]}
                                  {w.victim && " (lost)"}
                                </span>
                              ))}
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

function PairName({ id, name, color }: { id: number; name: string; color: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium">
      <span className="size-2.5 shrink-0 rounded-sm" style={{ background: color }} />
      <a href={`/character/${id}`} className="truncate hover:underline">
        {name}
      </a>
    </span>
  );
}

function CharCard({ c, color, now }: { c: CompareChar; color: string; now: number }) {
  const player = c.timeline.corps.filter((s) => !s.npc);
  return (
    <Card className="gap-3 overflow-hidden pt-0">
      <div className="h-1" style={{ background: color }} />
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3">
          <EntityImage kind="character" id={c.id} size={48} className="rounded-md" />
          <div className="min-w-0">
            <a
              href={`/character/${c.id}`}
              className={cn(
                "block truncate font-semibold hover:underline",
                c.biomassed && "line-through opacity-60",
              )}
            >
              {c.name ?? `#${c.id}`}
            </a>
            <div className="truncate text-xs text-muted-foreground">
              {c.corpName ?? "–"}
              {c.allianceName && ` · ${c.allianceName}`}
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Born</dt>
          <dd className="text-right tabular-nums" title={fmtDateTime(c.birthday)}>
            {fmtDate(c.birthday)}
          </dd>
          <dt className="text-muted-foreground">Age</dt>
          <dd className="text-right">{c.birthday ? fmtDuration(now - c.birthday) : "–"}</dd>
          <dt className="text-muted-foreground">Sec status</dt>
          <dd className="text-right">
            <SecStatus value={c.sec} />
          </dd>
          <dt className="text-muted-foreground">Player corps</dt>
          <dd className="text-right tabular-nums">{fmtNum(new Set(player.map((s) => s.id)).size)}</dd>
          <dt className="text-muted-foreground">Killmails</dt>
          <dd className="text-right tabular-nums">{fmtNum(c.killmails)}</dd>
        </dl>
      </CardContent>
    </Card>
  );
}
