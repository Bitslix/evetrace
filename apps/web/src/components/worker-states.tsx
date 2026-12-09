"use client";

import { LoaderCircleIcon } from "lucide-react";
import type { ReactNode } from "react";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@/components/ui/button";

/** Spinner line while a tab's data loads; `pending`: the worker computes it right now. */
export function WorkerLoading({
  pending,
  waiting,
  computing,
}: {
  pending: boolean;
  waiting: string;
  computing: string;
}) {
  return (
    <p
      className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"
      aria-busy="true"
    >
      <LoaderCircleIcon className="size-4 animate-spin text-primary" />
      {pending ? computing : waiting}
    </p>
  );
}

export function WorkerError({ what, error, retry }: { what: string; error: string; retry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-14 text-sm">
      <span className="text-red-700 dark:text-red-400">
        Failed to load {what}: {error}
      </span>
      <Button variant="outline" size="sm" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

/** "Computed 2 h ago" under a result the worker stored. */
export function ComputedAt({ at, children }: { at: number | null; children?: ReactNode }) {
  if (!at) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {children ?? "Computed"} <TimeAgo ts={at} />, refreshed every few hours.
    </p>
  );
}
