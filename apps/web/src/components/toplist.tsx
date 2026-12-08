import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { Delta } from "@/components/stat";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ToplistRow } from "@/lib/data/dashboard";
import { fmtNum } from "@/lib/format";

export type ToplistMetric = "members" | "delta" | "sec" | "corps";

/** One ranked top-10 list as produced by the worker's build-toplists job. */
export function Toplist({
  title,
  description,
  kind,
  rows,
  metric = "members",
  emptyHint,
}: {
  title: string;
  description?: string;
  kind: "corporation" | "alliance";
  rows: ToplistRow[] | undefined;
  metric?: ToplistMetric;
  /** Why the list can be empty; defaults to the two-hour rebuild. */
  emptyHint?: string;
}) {
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {!rows || rows.length === 0 ? (
          <EmptyState size="sm">
            {emptyHint ?? "The worker rebuilds these rankings every two hours as it collects data."}
          </EmptyState>
        ) : (
          <ol className="space-y-1.5">
            {rows.map((r, i) => (
              <li key={r.id} className="flex items-center gap-3 text-sm">
                <span className="w-5 shrink-0 text-right tabular-nums text-xs text-muted-foreground">
                  {i + 1}
                </span>
                <EntityLink kind={kind} id={r.id} name={r.name} size={22} className="flex-1" />
                <span className="shrink-0 text-right text-xs">
                  {metric === "delta" ? (
                    <Delta value={r.delta} />
                  ) : metric === "sec" ? (
                    <SecStatus value={r.sec} />
                  ) : metric === "corps" ? (
                    <span className="tabular-nums">{fmtNum(r.corps)} corps</span>
                  ) : (
                    <span className="tabular-nums">{fmtNum(r.members)}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
