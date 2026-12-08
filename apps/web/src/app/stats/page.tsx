import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity/entity-link";
import { StatCard } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getStats, type Stats } from "@/lib/data/dashboard";
import { fmtNum } from "@/lib/format";
import { PAGE_COPY } from "@/lib/page-copy";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: PAGE_COPY.stats.title,
  description: PAGE_COPY.stats.text,
  path: PAGE_COPY.stats.path,
});

export default function StatsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Statistics</h1>
        <p className="text-muted-foreground">
          What the database knows about New Eden, refreshed every four hours.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-[500px] w-full" />}>
        <StatsView />
      </Suspense>
    </div>
  );
}

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm font-medium tracking-wider text-muted-foreground uppercase">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

async function StatsView() {
  const s: Stats | null = await getStats();
  if (!s)
    return (
      <Card>
        <CardContent>
          <EmptyState title="No statistics yet">
            The worker builds them every four hours. On a fresh install, run{" "}
            <code className="tabular-nums">pnpm worker run build-stats</code>.
          </EmptyState>
        </CardContent>
      </Card>
    );
  return (
    <div className="space-y-8">
      <Section title="Characters">
        <StatCard
          label="Known characters"
          value={fmtNum(s.characters)}
          hint={`${fmtNum(s.charactersNamed)} with name`}
        />
        <StatCard
          label="Biomassed"
          value={fmtNum(s.charactersBiomassed)}
          hint={pct(s.charactersBiomassed, s.characters)}
        />
        <StatCard
          label="In alliances"
          value={fmtNum(s.charactersInAlliances)}
          hint={pct(s.charactersInAlliances, s.characters)}
        />
        <StatCard
          label="Faction warfare"
          value={fmtNum(s.charactersInFactionWarfare)}
          hint={pct(s.charactersInFactionWarfare, s.characters)}
        />
      </Section>
      <Section title="Corporations">
        <StatCard
          label="Player corporations"
          value={fmtNum(s.playerCorporations)}
          hint={`${fmtNum(s.npcCorporations)} NPC corps`}
        />
        <StatCard
          label="In alliances"
          value={fmtNum(s.alliedCorporations)}
          hint={pct(s.alliedCorporations, s.playerCorporations)}
        />
        <StatCard
          label="Recruiting (active)"
          value={fmtNum(s.activeCorporations)}
          hint="joins within 90 days"
        />
        <StatCard
          label="Closed"
          value={fmtNum(s.closedCorporations)}
          hint={`⌀ ${fmtNum(Math.round(s.avgPlayerCorpMembers ?? 0))} members per open corp`}
        />
      </Section>
      <Section title="Alliances & data">
        <StatCard
          label="Alliances"
          value={fmtNum(s.alliances)}
          hint={`${fmtNum(s.populatedAlliances)} with member corps`}
        />
        <StatCard
          label="Killmails"
          value={fmtNum(s.killmails)}
          hint={`${fmtNum(s.killmailParticipants)} participations`}
        />
        <StatCard
          label="Employment records"
          value={fmtNum(s.historyRows)}
          hint={`${fmtNum(s.historyPending)} histories pending`}
        />
        <StatCard label="Changes (24h)" value={fmtNum(s.changesLast24h)} />
      </Section>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Largest corporation</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <EntityLink
              kind="corporation"
              id={s.largestCorporation?.id}
              name={s.largestCorporation?.name}
              size={32}
            />
            <span className="tabular-nums">{fmtNum(s.largestCorporation?.members)}</span>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Largest alliance</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <EntityLink kind="alliance" id={s.largestAlliance?.id} name={s.largestAlliance?.name} size={32} />
            <span className="tabular-nums">{fmtNum(s.largestAlliance?.members)}</span>
          </CardContent>
        </Card>
      </div>
      <p className="text-xs text-muted-foreground">
        Generated <TimeAgo ts={Date.parse(s.generatedAt) / 1000} />
      </p>
    </div>
  );
}
