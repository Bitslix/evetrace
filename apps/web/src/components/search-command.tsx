"use client";

import { Building2Icon, GlobeIcon, LoaderCircleIcon, SearchIcon, ShieldIcon, UserIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EntityImage } from "@/components/entity/entity-image";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type { SearchHit } from "@/lib/data/search";
import { type EsiLookup, useEsiLookup } from "@/lib/use-esi-lookup";

const GROUPS = [
  { kind: "character", label: "Characters", icon: UserIcon },
  { kind: "corporation", label: "Corporations", icon: Building2Icon },
  { kind: "alliance", label: "Alliances", icon: ShieldIcon },
] as const;

const KIND_LABEL = { character: "Pilot", corporation: "Corporation", alliance: "Alliance" } as const;

/** Below the results: the name is not ours yet, so offer to ask EVE for it. */
function LookupGroup({ lookup, go }: { lookup: EsiLookup; go: (href: string) => void }) {
  const { name, state } = lookup;
  if (!name) return null;
  return (
    <CommandGroup heading="Not in our database yet?">
      {state.phase === "done" && state.hits.length > 0 ? (
        state.hits.map((h) => (
          <CommandItem
            key={`${h.kind}-${h.id}`}
            value={`lookup-${h.kind}-${h.id}`}
            onSelect={() => go(`/${h.kind}/${h.id}`)}
          >
            <EntityImage kind={h.kind} id={h.id} size={28} />
            <span className="min-w-0 flex-1 truncate">{h.name}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{KIND_LABEL[h.kind]}</span>
          </CommandItem>
        ))
      ) : state.phase === "asking" ? (
        <CommandItem value="lookup-asking" disabled aria-busy="true">
          <LoaderCircleIcon className="animate-spin" />
          Asking EVE for “{name}”…
        </CommandItem>
      ) : state.phase === "done" ? (
        <CommandItem value="lookup-none" disabled>
          <GlobeIcon />
          EVE knows nobody called “{name}”. Type the full name exactly as in game.
        </CommandItem>
      ) : (
        <CommandItem value="lookup-start" onSelect={lookup.start}>
          <GlobeIcon />
          {state.phase === "error" ? `Lookup failed (${state.error}), try again` : `Look up “${name}” in EVE`}
        </CommandItem>
      )}
    </CommandGroup>
  );
}

function isTyping(el: EventTarget | null) {
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export function SearchCommand() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !isTyping(e.target))) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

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
        if (id === seq.current) setHits(json.hits);
      } catch {
        if (id === seq.current) setHits([]);
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 150);
    return () => clearTimeout(t);
  }, [query]);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };
  const numericId = /^\d{5,10}$/.test(query.trim()) ? Number(query.trim()) : null;
  const lookup = useEsiLookup(query, hits, loading, go);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-9 shrink-0 items-center gap-2 rounded-md border bg-muted/40 px-3 text-sm whitespace-nowrap text-muted-foreground transition-colors hover:bg-muted lg:w-72"
      >
        <SearchIcon className="size-4" />
        <span className="hidden lg:inline">Search pilots, corps, alliances…</span>
        <span className="lg:hidden">Search</span>
        <kbd className="ml-auto hidden rounded border bg-background px-1.5 tabular-nums text-[10px] sm:inline-block">
          ⌘K
        </kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search"
        description="Find characters, corporations (also by ticker) and alliances"
      >
        {/* Server ranks the results; cmdk's own fuzzy filter must stay off. */}
        <Command shouldFilter={false}>
          <CommandInput placeholder="Name or ticker…" value={query} onValueChange={setQuery} />
          <CommandList>
            {query.trim().length >= 2 && !loading && hits.length === 0 && !numericId && !lookup.name && (
              <CommandEmpty>No results.</CommandEmpty>
            )}
            {query.trim().length < 2 && (
              <div className="px-4 py-6 text-center text-sm text-muted-foreground">
                Type at least two characters. Press <kbd className="tabular-nums">/</kbd> anywhere to open
                search.
              </div>
            )}
            {numericId && (
              <CommandGroup heading="By id">
                <CommandItem value={`id-${numericId}`} onSelect={() => go(`/id/${numericId}`)}>
                  <SearchIcon />
                  Open EVE id <span className="tabular-nums">{numericId}</span>
                </CommandItem>
              </CommandGroup>
            )}
            {GROUPS.map(({ kind, label, icon: Icon }) => {
              const group = hits.filter((h) => h.kind === kind);
              if (group.length === 0) return null;
              return (
                <CommandGroup key={kind} heading={label}>
                  {group.map((h) => (
                    <CommandItem
                      key={`${kind}-${h.id}`}
                      value={`${kind}-${h.id}`}
                      onSelect={() => go(`/${kind}/${h.id}`)}
                      className={h.closed ? "opacity-60" : undefined}
                    >
                      <EntityImage kind={kind} id={h.id} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate">{h.name}</span>
                          {h.ticker && (
                            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                              [{h.ticker}]
                            </span>
                          )}
                          {h.closed && (
                            <span className="shrink-0 text-xs text-red-700 dark:text-red-400">
                              {kind === "character" ? "recycled" : "closed"}
                            </span>
                          )}
                        </div>
                        {h.sub && !h.closed && (
                          <div className="truncate text-xs text-muted-foreground">{h.sub}</div>
                        )}
                      </div>
                      <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                        {h.members !== null && (
                          <span className="tabular-nums">{h.members.toLocaleString("en-US")}</span>
                        )}
                        <Icon className="size-3.5" />
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              );
            })}
            {query.trim().length >= 2 && !loading && <LookupGroup lookup={lookup} go={go} />}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
