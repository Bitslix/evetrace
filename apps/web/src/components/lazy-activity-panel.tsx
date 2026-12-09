"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ActivityPanel } from "@/components/activity-panel";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { GroupActivity } from "@/lib/data/activity";

type Ready = Extract<GroupActivity, { status: "ready" }>;

/** Fetched profiles, kept a few minutes so switching tabs back and forth does not ask again. */
const KEEP_MS = 5 * 60_000;
const fetched = new Map<string, { at: number; result: Ready }>();

/** While the worker computes a big profile: ask again this often, for at most this long. */
const POLL_MS = 3_000;
const POLL_FOR_MS = 3 * 60_000;

/**
 * The activity profile of a corporation or alliance, fetched when its tab is opened (the panel
 * mounts only then) instead of with the page. The biggest ones are computed by the worker: until
 * it is done the server answers "pending" and this asks again every few seconds.
 */
export function LazyActivityPanel({ kind, id }: { kind: "corporation" | "alliance"; id: number }) {
  const url = `/api/v2/${kind}/${id}/activity`;
  const [result, setResult] = useState<Ready | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt re-runs the fetch on Retry.
  useEffect(() => {
    const hit = fetched.get(url);
    if (hit && Date.now() - hit.at < KEEP_MS) {
      setResult(hit.result);
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    setError(null);
    const ask = async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as GroupActivity;
        if (!live) return;
        if (json.status === "ready") {
          fetched.set(url, { at: Date.now(), result: json });
          setPending(false);
          setResult(json);
        } else if (Date.now() - started < POLL_FOR_MS) {
          setPending(true);
          timer = setTimeout(ask, POLL_MS);
        } else {
          setPending(false);
          setError("still being computed, try again in a few minutes");
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [url, attempt]);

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
        <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)}>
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
