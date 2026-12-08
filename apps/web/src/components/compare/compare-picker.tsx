"use client";

import { Loader2Icon, PlusIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { EntityImage } from "@/components/entity/entity-image";
import { Input } from "@/components/ui/input";
import type { SearchHit } from "@/lib/data/search";
import { charColor } from "./colors";

const MAX = 4;
const href = (ids: number[]) => (ids.length ? `/compare?ids=${ids.join(",")}` : "/compare");

export function ComparePicker({ chars }: { chars: { id: number; name: string | null }[] }) {
  const router = useRouter();
  const ids = chars.map((c) => c.id);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setHits([]);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`);
        const json = (await res.json()) as { hits: SearchHit[] };
        if (id === seq.current) setHits(json.hits.filter((h) => h.kind === "character"));
      } finally {
        if (id === seq.current) setLoading(false);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const visible = hits.filter((h) => !ids.includes(h.id));

  const add = (id: number) => {
    setQ("");
    setOpen(false);
    router.push(href([...ids, id]));
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {chars.map((c, i) => (
        <span
          key={c.id}
          className="inline-flex items-center gap-1.5 rounded-full border py-0.5 pr-1 pl-0.5 text-sm"
        >
          <span className="relative">
            <EntityImage kind="character" id={c.id} size={22} className="rounded-full" />
            <span
              className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background"
              style={{ background: charColor(i) }}
            />
          </span>
          <span className="max-w-40 truncate">{c.name ?? `#${c.id}`}</span>
          <Link
            href={href(ids.filter((x) => x !== c.id))}
            aria-label={`Remove ${c.name ?? c.id}`}
            className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-3.5" />
          </Link>
        </span>
      ))}
      {ids.length < MAX && (
        <div className="relative">
          <PlusIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                const n = Number(q.trim());
                if (visible[0]) add(visible[0].id);
                else if (Number.isSafeInteger(n) && n > 0) add(n);
              }
              if (e.key === "Escape") setOpen(false);
            }}
            placeholder="Add character (name or id)…"
            className="h-8 w-64 pl-8"
            aria-label="Add character to compare"
          />
          {loading && (
            <Loader2Icon className="absolute top-1/2 right-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          )}
          {open && visible.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-72 w-80 overflow-auto rounded-md border bg-popover p-1">
              {visible.slice(0, 10).map((h) => (
                <li key={h.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => add(h.id)}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted"
                  >
                    <EntityImage kind="character" id={h.id} size={22} className="rounded" />
                    <span className="min-w-0 flex-1 truncate">{h.name}</span>
                    {h.sub && (
                      <span className="max-w-32 truncate text-xs text-muted-foreground">{h.sub}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
