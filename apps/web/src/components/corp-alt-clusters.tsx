"use client";

import { GitCompareArrowsIcon, InfoIcon } from "lucide-react";
import Link from "next/link";
import { scoreBand } from "@/components/alt-list";
import { EntityLink } from "@/components/entity/entity-link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ComputedAt, WorkerError, WorkerLoading } from "@/components/worker-states";
import type { CorpAlts } from "@/lib/data/alts";
import { fmtNum } from "@/lib/format";
import { useWorkerFetch } from "@/lib/use-worker-fetch";
import { cn } from "@/lib/utils";

/**
 * Groups of current members that look like one player, fetched when the Alt clusters tab opens
 * (the panel mounts only then). Scoring every pair of up to 300 members takes seconds for a big
 * corporation, so the worker does it; until it is done this asks again every few seconds.
 */
export function CorpAltClusters({ corpId }: { corpId: number }) {
  const { result, pending, error, retry } = useWorkerFetch<{
    status: "ready";
    data: CorpAlts;
    computedAt: number | null;
  }>(`/api/v2/corporation/${corpId}/alt-clusters`);
  if (result)
    return (
      <div className="space-y-2">
        <ClusterList {...result.data} />
        <ComputedAt at={result.computedAt}>Clusters scored</ComputedAt>
      </div>
    );
  if (error) return <WorkerError what="the alt clusters" error={error} retry={retry} />;
  return (
    <WorkerLoading
      pending={pending}
      waiting="Analysing current members…"
      computing="Scoring every pair of current members: a big corporation takes a moment…"
    />
  );
}

function ClusterList({ analysed, clusters }: CorpAlts) {
  const inClusters = clusters.reduce((s, c) => s + c.members.length, 0);
  return (
    <div className="space-y-4">
      <div className="flex gap-2 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
        <InfoIcon className="mt-0.5 size-3.5 shrink-0" />
        <p>
          Members linked by strong alt signals (score ≥ 40), based on {fmtNum(analysed)} of the most recently
          joined current members. <strong>Indications, not proof</strong> – groups of friends who always move
          together end up here as well.
        </p>
      </div>
      {clusters.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">
          No alt clusters found among current members.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {fmtNum(clusters.length)} cluster{clusters.length === 1 ? "" : "s"} with {fmtNum(inClusters)}{" "}
            characters.
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            {clusters.map((c) => {
              const band = scoreBand(c.topScore);
              const names = new Map(c.members.map((m) => [m.id, m.name ?? `#${m.id}`]));
              return (
                <Card key={c.members.map((m) => m.id).join(":")}>
                  <CardHeader className="flex flex-row items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <CardTitle className="text-sm">{c.members.length} characters</CardTitle>
                      <CardDescription>strongest link {c.topScore}</CardDescription>
                    </div>
                    <Badge variant="outline" className={cn("shrink-0", band.className)}>
                      {band.label}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                      {c.members.map((m) => (
                        <EntityLink key={m.id} kind="character" id={m.id} name={m.name} size={20} />
                      ))}
                    </div>
                    <ul className="space-y-1 rounded-md bg-muted/50 p-2 text-xs">
                      {c.edges.slice(0, 6).map((e) => (
                        <li key={`${e.a}:${e.b}`} className="flex items-center gap-2">
                          <span className="w-7 text-right tabular-nums">{e.score}</span>
                          <span className="min-w-0 flex-1 truncate">
                            {names.get(e.a)} ↔ {names.get(e.b)}
                            <span className="ml-1.5 text-muted-foreground">{e.reasons.join(", ")}</span>
                          </span>
                          <Link
                            href={`/compare?ids=${e.a},${e.b}`}
                            aria-label={`Compare ${names.get(e.a)} and ${names.get(e.b)}`}
                            className="text-muted-foreground hover:text-primary"
                          >
                            <GitCompareArrowsIcon className="size-3.5" />
                          </Link>
                        </li>
                      ))}
                      {c.edges.length > 6 && (
                        <li className="pl-9 text-muted-foreground">+{c.edges.length - 6} more links</li>
                      )}
                    </ul>
                    {c.members.length <= 4 && (
                      <Link
                        href={`/compare?ids=${c.members.map((m) => m.id).join(",")}`}
                        className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"
                      >
                        <GitCompareArrowsIcon className="size-4" /> Compare all
                      </Link>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
