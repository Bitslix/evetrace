"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { TimeAgo } from "@/components/time-ago";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { MemberListKind, MemberRow } from "@/lib/data/corporations";
import { fmtDate, fmtDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 100;

const LABELS: Record<MemberListKind, string> = {
  current: "Current",
  joined: "Joined",
  departed: "Departed",
};

/** Member lists with "load more" paging via /api/v2/corporation/[id]/members. */
export function MemberList({
  corpId,
  lists,
  initialList,
  initialRows,
  counts,
}: {
  corpId: number;
  lists: MemberListKind[];
  initialList: MemberListKind;
  initialRows: MemberRow[];
  counts: Partial<Record<MemberListKind, number>>;
}) {
  const [list, setList] = useState(initialList);
  const [rows, setRows] = useState<Record<string, MemberRow[]>>({ [initialList]: initialRows });
  const [pages, setPages] = useState<Record<string, number>>({ [initialList]: 1 });
  const [done, setDone] = useState<Record<string, boolean>>({
    [initialList]: initialRows.length < PAGE_SIZE,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(kind: MemberListKind, page: number) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v2/corporation/${corpId}/members?list=${kind}&page=${page}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { rows: MemberRow[] };
      setRows((r) => ({ ...r, [kind]: page === 1 ? json.rows : [...(r[kind] ?? []), ...json.rows] }));
      setPages((p) => ({ ...p, [kind]: page }));
      setDone((d) => ({ ...d, [kind]: json.rows.length < PAGE_SIZE }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  function select(kind: MemberListKind) {
    setList(kind);
    if (!rows[kind]) void load(kind, 1);
  }

  const now = Math.floor(Date.now() / 1000);
  const current = rows[list] ?? [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5 px-4 pt-4">
        {lists.map((k) => (
          <Button key={k} size="sm" variant={k === list ? "default" : "outline"} onClick={() => select(k)}>
            {LABELS[k]}
            {counts[k] !== undefined && (
              <span className="tabular-nums text-xs opacity-70">{counts[k]?.toLocaleString("en-US")}</span>
            )}
          </Button>
        ))}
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
          {current.length === 0 && !loading && (
            <TableRow>
              <TableCell colSpan={7} className="whitespace-normal">
                <EmptyState title="No characters known for this list yet">
                  Members are found through killmails, page visits and employment histories.
                </EmptyState>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <div className="flex items-center justify-center gap-3 pb-4">
        {error && <span className="text-sm text-red-700 dark:text-red-400">Failed to load: {error}</span>}
        {loading && <LoaderCircleIcon className="size-4 animate-spin text-primary" />}
        {!done[list] && !loading && rows[list] && (
          <Button variant="outline" size="sm" onClick={() => load(list, (pages[list] ?? 1) + 1)}>
            Load more
          </Button>
        )}
      </div>
    </div>
  );
}
