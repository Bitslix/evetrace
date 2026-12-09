"use client";

import { lookupName, type NameLookup } from "@evetrace/shared";
import { useEffect, useRef, useState } from "react";
import type { LookupResponse } from "@/app/api/lookup/route";
import type { SearchHit } from "@/lib/data/search";

/** The worker answers within a second or two; ask this often, for at most this long. */
const POLL_MS = 1_500;
const POLL_FOR_MS = 60_000;

export type EsiLookupState =
  | { phase: "idle" }
  | { phase: "asking" }
  | { phase: "done"; hits: NameLookup["hits"] }
  | { phase: "error"; error: string };

export interface EsiLookup {
  /** The query as an EVE name, when it can be one and the search has no exact match for it. */
  name: string | null;
  state: EsiLookupState;
  start(): void;
}

/**
 * "Not in our database? Look it up in EVE": resolves the exact name on ESI through the worker
 * (GET /api/lookup, pending until the worker is done) and returns every pilot, corporation and
 * alliance by that name. Offered only when the search found no exact match. A single match is
 * opened right away through `go`.
 */
export function useEsiLookup(
  query: string,
  hits: SearchHit[],
  searching: boolean,
  go: (href: string) => void,
): EsiLookup {
  const candidate = /^\d+$/.test(query.trim()) ? null : lookupName(query);
  const exact = candidate && hits.some((h) => h.name.toLowerCase() === candidate.toLowerCase());
  const name = candidate && !exact && !searching ? candidate : null;

  const [state, setState] = useState<EsiLookupState>({ phase: "idle" });
  const [asked, setAsked] = useState<string | null>(null);
  const run = useRef(0);

  // A new query drops whatever the last lookup was doing.
  useEffect(() => {
    if (asked !== null && asked.toLowerCase() !== candidate?.toLowerCase()) {
      run.current++;
      setAsked(null);
      setState({ phase: "idle" });
    }
  }, [candidate, asked]);

  const start = () => {
    if (!name) return;
    const id = ++run.current;
    const started = Date.now();
    setAsked(name);
    setState({ phase: "asking" });
    const ask = async () => {
      try {
        const res = await fetch(`/api/lookup?name=${encodeURIComponent(name)}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as LookupResponse;
        if (id !== run.current) return;
        if (json.status !== "ready") {
          if (Date.now() - started < POLL_FOR_MS) setTimeout(ask, POLL_MS);
          else setState({ phase: "error", error: "EVE is slow to answer right now, try again in a minute" });
          return;
        }
        setState({ phase: "done", hits: json.hits });
        const only = json.hits.length === 1 ? json.hits[0] : undefined;
        if (only) go(`/${only.kind}/${only.id}`);
      } catch (e) {
        if (id === run.current)
          setState({ phase: "error", error: e instanceof Error ? e.message : String(e) });
      }
    };
    void ask();
  };

  return { name: asked ?? name, state, start };
}
