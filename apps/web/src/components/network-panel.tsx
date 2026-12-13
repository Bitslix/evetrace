import { NetworkGraph } from "@/components/charts/network-graph";
import { EntityLink } from "@/components/entity/entity-link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Network } from "@/lib/data/network";
import { fmtNum } from "@/lib/format";

/** Graph on top with the two lists below; from 1920px graph and lists share one row, no scrolling. */
export function NetworkPanel({ data }: { data: Network }) {
  return (
    <div className="grid items-start gap-4 md:grid-cols-2 3xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <Card className="md:col-span-2 3xl:col-span-1">
        <CardContent>
          <NetworkGraph data={data} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Flies most with</CardTitle>
        </CardHeader>
        <CardContent>
          <PeopleList
            rows={data.copilots.map((c) => ({
              ...c,
              value: `${fmtNum(c.shared)} kill${c.shared === 1 ? "" : "s"}`,
            }))}
            empty="No shared killmails yet."
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Most frequent opponents</CardTitle>
        </CardHeader>
        <CardContent>
          <PeopleList
            rows={data.opponents.map((o) => ({
              ...o,
              value: (
                <>
                  <span className="text-emerald-700 dark:text-emerald-400">{fmtNum(o.kills)}</span> /{" "}
                  <span className="text-red-700 dark:text-red-400">{fmtNum(o.losses)}</span>
                </>
              ),
            }))}
            empty="No opponents on record."
            hint="killed / killed by"
          />
        </CardContent>
      </Card>
    </div>
  );
}

/** The tab asks again until every name is in (see LazyNetworkPanel). */
const LIVE = { live: true };

function PeopleList({
  rows,
  empty,
  hint,
}: {
  rows: { id: number; name: string | null; corpName: string | null; value: React.ReactNode }[];
  empty: string;
  hint?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {hint && <li className="text-right text-[11px] text-muted-foreground">{hint}</li>}
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3 text-sm">
          <div className="min-w-0 flex-1">
            <EntityLink kind="character" id={r.id} name={r.name} size={20} pending={LIVE} />
          </div>
          <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:block">
            {r.corpName}
          </span>
          <span className="shrink-0 text-xs tabular-nums">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}
