"use client";

import { NetworkPanel } from "@/components/network-panel";
import { WorkerError, WorkerLoading } from "@/components/worker-states";
import type { Network } from "@/lib/data/network";
import { hasUnnamed } from "@/lib/network-names";
import { useWorkerFetch } from "@/lib/use-worker-fetch";

/** The Network tab of the character page, fetched when it opens; it hangs on the alt scoring and the killmail pull. */
export function LazyNetworkPanel({ id }: { id: number }) {
  const { result, pending, error, retry } = useWorkerFetch<{ status: "ready"; data: Network }>(
    `/api/v2/character/${id}/network`,
    // Pilots met in a killmail moments ago may lack their name: ask again until they have it.
    (r) => hasUnnamed(r.data),
  );
  if (result) return <NetworkPanel data={result.data} />;
  if (error) return <WorkerError what="the network" error={error} retry={retry} />;
  return (
    <WorkerLoading
      pending={pending}
      waiting="Reading co-pilots and opponents…"
      computing="Scoring possible alts and pulling killmails for the graph: this takes a moment…"
    />
  );
}
