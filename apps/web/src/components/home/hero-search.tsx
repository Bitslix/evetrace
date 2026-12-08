"use client";

import { ArrowRightIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { EntityImage } from "@/components/entity/entity-image";
import type { SearchHit } from "@/lib/data/search";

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
  const go = (h: SearchHit | undefined) => {
    if (h) router.push(`/${h.kind}/${h.id}`);
    else if (numericId) router.push(`/id/${numericId}`);
  };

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
              setActive((a) => Math.min(a + 1, hits.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(hits[active]);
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
          <li className="text-primary-foreground/80">
            {numericId ? (
              <button type="button" onClick={() => go(undefined)} className="underline underline-offset-4">
                Open EVE id {numericId}
              </button>
            ) : (
              "Nobody by that name yet."
            )}
          </li>
        ) : (
          hits.map((h, i) => (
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
      </ul>
    </div>
  );
}
