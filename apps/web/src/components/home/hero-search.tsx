"use client";

import { ArrowRightIcon, LoaderCircleIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { EntityImage } from "@/components/entity/entity-image";
import type { SearchHit } from "@/lib/data/search";
import { type EsiLookup, useEsiLookup } from "@/lib/use-esi-lookup";

const KIND_LABEL = { character: "Pilot", corporation: "Corporation", alliance: "Alliance" } as const;

/** Under the hits (or instead of them): the name is not ours yet, so offer to ask EVE for it. */
function LookupLine({ lookup, open }: { lookup: EsiLookup; open: (href: string) => void }) {
  const { name, state } = lookup;
  if (!name) return null;
  if (state.phase === "idle")
    return (
      <li className="text-primary-foreground/80">
        Not here yet?{" "}
        <button type="button" onClick={lookup.start} className="underline underline-offset-4">
          Look up “{name}” in EVE
        </button>
      </li>
    );
  if (state.phase === "asking")
    return (
      <li className="flex items-center gap-2 text-primary-foreground/80" aria-busy="true">
        <LoaderCircleIcon className="size-4 animate-spin" />
        Asking EVE for “{name}”…
      </li>
    );
  if (state.phase === "error")
    return (
      <li className="text-primary-foreground/80">
        Lookup failed: {state.error}.{" "}
        <button type="button" onClick={lookup.start} className="underline underline-offset-4">
          Try again
        </button>
      </li>
    );
  if (state.hits.length === 0)
    return (
      <li className="text-primary-foreground/80">
        EVE knows nobody called “{name}”. Type the full name exactly as in game.
      </li>
    );
  return (
    <>
      {state.hits.map((h) => (
        <li key={`${h.kind}-${h.id}`}>
          <button
            type="button"
            onClick={() => open(`/${h.kind}/${h.id}`)}
            className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-primary-foreground/15"
          >
            <EntityImage kind={h.kind} id={h.id} size={28} />
            <span className="min-w-0 flex-1 truncate font-medium">{h.name}</span>
            <span className="shrink-0 text-sm opacity-80">{KIND_LABEL[h.kind]}</span>
          </button>
        </li>
      ))}
    </>
  );
}

/**
 * The board's live tile: a search field that answers while you type, right in the tile.
 * Enter opens the highlighted hit; a bare number opens that EVE id.
 */
export function HeroSearch() {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
        const json = (await res.json()) as { hits: SearchHit[] };
        if (id === seq.current) {
          setHits(json.hits.slice(0, 5));
          setActive(0);
        }
      } catch {
        if (id === seq.current) setHits([]);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 120);
    return () => clearTimeout(t);
  }, [query]);

  const numericId = /^\d{5,10}$/.test(query.trim()) ? Number(query.trim()) : null;
  const open = (href: string) => router.push(href);
  const lookup = useEsiLookup(query, hits, loading, open);
  const go = (h: SearchHit | undefined) => {
    if (h) open(`/${h.kind}/${h.id}`);
    else if (numericId) open(`/id/${numericId}`);
    else if (lookup.name && lookup.state.phase === "idle") lookup.start();
  };
  // Room for the lookup line: one hit fewer while it shows.
  const shown = lookup.name ? hits.slice(0, 4) : hits;

  return (
    <div className="flex h-full flex-col gap-3">
      <label htmlFor={`${listId}-q`} className="display text-[clamp(1.75rem,2.4cqi,3.25rem)]">
        Look anyone up
      </label>
      <div className="flex items-center gap-2 rounded-md bg-primary-foreground px-3 text-primary">
        <SearchIcon className="size-5 shrink-0" />
        <input
          id={`${listId}-q`}
          type="search"
          autoComplete="off"
          spellCheck={false}
          placeholder="Pilot, corp, ticker or id"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, shown.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(shown[active]);
            }
          }}
          className="h-12 min-w-0 flex-1 bg-transparent text-lg text-primary outline-none placeholder:text-primary/60"
        />
      </div>
      <ul id={listId} aria-label="Results" aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-1">
        {query.trim().length < 2 ? (
          <li className="text-primary-foreground/80">
            Results appear here as you type. Press <kbd>/</kbd> anywhere for the full search.
          </li>
        ) : !loading && hits.length === 0 ? (
          (numericId || !lookup.name) && (
            <li className="text-primary-foreground/80">
              {numericId ? (
                <button type="button" onClick={() => go(undefined)} className="underline underline-offset-4">
                  Open EVE id {numericId}
                </button>
              ) : (
                "Nobody by that name yet."
              )}
            </li>
          )
        ) : (
          shown.map((h, i) => (
            <li key={`${h.kind}-${h.id}`}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                aria-current={i === active || undefined}
                onClick={() => go(h)}
                className={`flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors ${
                  i === active ? "bg-primary-foreground text-primary" : "hover:bg-primary-foreground/15"
                }`}
              >
                <EntityImage kind={h.kind} id={h.id} size={28} />
                <span className="min-w-0 flex-1 truncate font-medium">{h.name}</span>
                {h.ticker && <span className="shrink-0 text-sm opacity-80">[{h.ticker}]</span>}
                {i === active && <ArrowRightIcon className="size-4 shrink-0" />}
              </button>
            </li>
          ))
        )}
        {query.trim().length >= 2 && !loading && <LookupLine lookup={lookup} open={open} />}
      </ul>
    </div>
  );
}
