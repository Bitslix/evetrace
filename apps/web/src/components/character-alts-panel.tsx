"use client";

import { AltDisclaimer, AltList, LinkedAltList } from "@/components/alt-list";
import { ComputedAt, WorkerError, WorkerLoading } from "@/components/worker-states";
import type { AltCandidate, LinkedAlt } from "@/lib/data/alts";
import { useWorkerFetch } from "@/lib/use-worker-fetch";

interface AltsResponse {
  status: "ready";
  computedAt: number | null;
  candidates: AltCandidate[];
  linked: LinkedAlt[];
}

/**
 * The Possible alts tab of the character page, fetched when it opens. Scoring an active pilot
 * takes seconds, so the worker does it; until it is done this asks again every few seconds.
 */
export function CharacterAltsPanel({ id }: { id: number }) {
  const { result, pending, error, retry } = useWorkerFetch<AltsResponse>(`/api/v2/character/${id}/alts`);
  if (result)
    return (
      <div className="space-y-2">
        <AltList mainId={id} candidates={result.candidates} />
        <LinkedAltList mainId={id} linked={result.linked} />
        <ComputedAt at={result.computedAt}>Scored</ComputedAt>
      </div>
    );
  return (
    <div className="space-y-4">
      <AltDisclaimer />
      {error ? (
        <WorkerError what="the possible alts" error={error} retry={retry} />
      ) : (
        <WorkerLoading
          pending={pending}
          waiting="Looking for possible alts…"
          computing="Scoring possible alts: comparing corp moves, killmails and names takes a moment…"
        />
      )}
    </div>
  );
}
