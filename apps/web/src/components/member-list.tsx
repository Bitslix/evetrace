"use client";

import { LoaderCircleIcon, SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MemberListKind, MemberRow } from "@/lib/data/corporations";
import { fmtDate, fmtDuration } from "@/lib/format";
import { useEndlessScroll } from "@/lib/use-endless-scroll";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 100;

const LABELS: Record<MemberListKind, string> = {
  current: "Current",
  joined: "Joined",
  departed: "Departed",
};

/** Loaded rows are kept per list and name filter: "current" and "current|bob" are separate. */
function keyOf(kind: MemberListKind, q: string): string {
  return q ? `${kind}|${q.toLowerCase()}` : kind;
}

/**
 * Member lists with endless scroll via /api/v2/corporation/[id]/members: the next 100 load while
 * the end of the table is still a screen away. The name filter is applied by the server, so it
 * also finds members on pages not loaded yet. The first page is fetched when the list mounts, i.e.
 * when the Members tab is opened: for a big corporation it sorts thousands of members.
 */
export function MemberList({
  corpId,
  lists,
  initialList,
  counts,
}: {
  corpId: number;
  lists: MemberListKind[];
  initialList: MemberListKind;
  counts: Partial<Record<MemberListKind, number>>;
}) {
  const [list, setList] = useState(initialList);
  // What is typed, and the filter in use (trimmed, applied a moment after typing stops).
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const typing = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Everything below is kept per list and filter, so switching back shows what was loaded.
  const [rows, setRows] = useState<Record<string, MemberRow[]>>({});
  const [pages, setPages] = useState<Record<string, number>>({});
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  async function load(kind: MemberListKind, q: string, page: number) {
    const k = keyOf(kind, q);
    setLoading((l) => ({ ...l, [k]: true }));
    setError(null);
    try {
      const params = new URLSearchParams({ list: kind, page: String(page) });
      if (q) params.set("q", q);
      const res = await fetch(`/api/v2/corporation/${corpId}/members?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { rows: MemberRow[] };
      setRows((r) => ({ ...r, [k]: page === 1 ? json.rows : [...(r[k] ?? []), ...json.rows] }));
      setPages((p) => ({ ...p, [k]: page }));
      setDone((d) => ({ ...d, [k]: json.rows.length < PAGE_SIZE }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading((l) => ({ ...l, [k]: false }));
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: only the first list, once on mount.
  useEffect(() => {
    void load(initialList, "", 1);
  }, []);

  function show(kind: MemberListKind, q: string) {
    setList(kind);
    setTerm(q);
    const k = keyOf(kind, q);
    if (!rows[k] && !loading[k]) void load(kind, q, 1);
  }

  function search(value: string) {
    setQuery(value);
    clearTimeout(typing.current);
    typing.current = setTimeout(() => show(list, value.trim()), 250);
  }

  const now = Math.floor(Date.now() / 1000);
  const key = keyOf(list, term);
  const current = rows[key] ?? [];
  const busy = loading[key] ?? false;
  const sentinel = useEndlessScroll(
    () => load(list, term, (pages[key] ?? 1) + 1),
    !done[key] && !busy && !error && !!rows[key],
    key,
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5 px-4 pt-4">
        {lists.map((k) => (
          <Button
            key={k}
            size="sm"
            variant={k === list ? "default" : "outline"}
            onClick={() => show(k, term)}
          >
            {LABELS[k]}
            {counts[k] !== undefined && (
              <span className="tabular-nums text-xs opacity-70">{counts[k]?.toLocaleString("en-US")}</span>
            )}
          </Button>
        ))}
        <InputGroup className="ml-auto w-full bg-background sm:w-56">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="text"
            enterKeyHint="search"
            value={query}
            maxLength={40}
            onChange={(e) => search(e.target.value)}
            placeholder="Filter by name"
            aria-label="Filter members by name"
          />
          {query && (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear filter"
                onClick={() => {
                  clearTimeout(typing.current);
                  setQuery("");
                  show(list, "");
                }}
              >
                <XIcon />
              </InputGroupButton>
            </InputGroupAddon>
          )}
        </InputGroup>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Character</TableHead>
            <TableHead className="text-right">Sec</TableHead>
            <TableHead>Born</TableHead>
            <TableHead>Joined</TableHead>
            {list !== "current" && <TableHead>Left</TableHead>}
            <TableHead className="text-right">{list === "current" ? "Member for" : "Stayed"}</TableHead>
            <TableHead className="pr-4 text-right">Last activity</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {current.map((m) => (
            <TableRow key={`${m.id}-${m.start_date}`} className={cn(m.is_biomassed && "opacity-50")}>
              <TableCell className="max-w-72 pl-4">
                <EntityLink kind="character" id={m.id} name={m.name} size={22} />
              </TableCell>
              <TableCell className="text-right">
                <SecStatus value={m.security_status} />
              </TableCell>
              <TableCell className="text-xs tabular-nums">{fmtDate(m.birthday)}</TableCell>
              <TableCell className="text-xs tabular-nums">{fmtDate(m.start_date)}</TableCell>
              {list !== "current" && (
                <TableCell className="text-xs tabular-nums">
                  {m.end_date ? fmtDate(m.end_date) : <span className="text-primary">current</span>}
                </TableCell>
              )}
              <TableCell className="text-right text-xs tabular-nums">
                {m.start_date ? fmtDuration((m.end_date ?? now) - m.start_date) : "–"}
              </TableCell>
              <TableCell className="pr-4 text-right text-xs tabular-nums">
                {m.last_killmail_at ? (
                  <TimeAgo ts={m.last_killmail_at} />
                ) : (
                  <span className="text-muted-foreground">none seen</span>
                )}
              </TableCell>
            </TableRow>
          ))}
          {current.length === 0 && !busy && rows[key] && (
            <TableRow>
              <TableCell colSpan={7} className="whitespace-normal">
                {term ? (
                  <EmptyState title={`No ${LABELS[list].toLowerCase()} characters match “${term}”`}>
                    The filter looks for the text anywhere in a name.
                  </EmptyState>
                ) : (
                  <EmptyState title="No characters known for this list yet">
                    Members are found through killmails, page visits and employment histories.
                  </EmptyState>
                )}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <div ref={sentinel} className="flex min-h-4 items-center justify-center gap-3 pb-4">
        {busy && <LoaderCircleIcon className="size-4 animate-spin text-primary" aria-label="Loading" />}
        {error && (
          <>
            <span className="text-sm text-red-700 dark:text-red-400">Failed to load: {error}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => load(list, term, rows[key] ? (pages[key] ?? 1) + 1 : 1)}
            >
              Retry
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
