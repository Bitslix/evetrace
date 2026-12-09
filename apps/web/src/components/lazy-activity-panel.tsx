"use client";

import { LoaderCircleIcon } from "lucide-react";
import { ActivityPanel } from "@/components/activity-panel";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { GroupActivity } from "@/lib/data/activity";
import { useWorkerFetch } from "@/lib/use-worker-fetch";

type Ready = Extract<GroupActivity, { status: "ready" }>;

/**
 * The activity profile of a corporation or alliance, fetched when its tab is opened (the panel
 * mounts only then) instead of with the page. The biggest ones are computed by the worker: until
 * it is done the server answers "pending" and this asks again every few seconds.
 */
export function LazyActivityPanel({ kind, id }: { kind: "corporation" | "alliance"; id: number }) {
  const { result, pending, error, retry } = useWorkerFetch<Ready>(`/api/v2/${kind}/${id}/activity`);

  if (result)
    return (
      <div className="space-y-2">
        <ActivityPanel data={result.data} scope="group" zkill={{ kind, id }} />
        {result.computedAt && (
          <p className="text-xs text-muted-foreground">
            Profile computed <TimeAgo ts={result.computedAt} />, refreshed every few hours.
          </p>
        )}
      </div>
    );
  if (error)
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-14 text-sm">
        <span className="text-red-700 dark:text-red-400">Failed to load the activity profile: {error}</span>
        <Button variant="outline" size="sm" onClick={retry}>
          Retry
        </Button>
      </div>
    );
  return (
    <div className="space-y-4" aria-busy="true">
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircleIcon className="size-4 animate-spin text-primary" />
        {pending
          ? "Computing the activity profile: this one has a lot of killmails and takes a moment…"
          : "Reading killmails…"}
      </p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
