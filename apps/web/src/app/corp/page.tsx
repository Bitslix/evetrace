import type { Metadata } from "next";
import { Suspense } from "react";
import { TimeAgo } from "@/components/time-ago";
import { Toplist, type ToplistMetric } from "@/components/toplist";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getToplists } from "@/lib/data/dashboard";
import { PAGE_COPY } from "@/lib/page-copy";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: PAGE_COPY.corp.title,
  description: PAGE_COPY.corp.text,
  path: PAGE_COPY.corp.path,
});

const DELTA_EMPTY =
  "Gains and losses are measured from daily member counts. They show up once a week of counts has been recorded.";

const LISTS: { key: string; title: string; description: string; metric?: ToplistMetric; empty?: string }[] = [
  { key: "biggest", title: "Biggest", description: "Most members (active corps)" },
  { key: "active", title: "Most active", description: "Size × recruiting activity", metric: "members" },
  {
    key: "growing",
    title: "Growing",
    description: "Members gained in 7 days",
    metric: "delta",
    empty: DELTA_EMPTY,
  },
  {
    key: "shrinking",
    title: "Shrinking",
    description: "Members lost in 7 days",
    metric: "delta",
    empty: DELTA_EMPTY,
  },
  { key: "pirate", title: "Pirates", description: "Low average sec status × size", metric: "sec" },
  { key: "carebear", title: "Carebears", description: "High average sec status × size", metric: "sec" },
  {
    key: "newest_recruiting",
    title: "New & recruiting",
    description: "Young corps with > 25 members, growing",
    metric: "delta",
  },
];

export default function CorpsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Corporations</h1>
        <p className="text-muted-foreground">
          Rankings of player corporations, rebuilt every two hours by the worker.
        </p>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] w-full" />}>
        <CorpLists />
      </Suspense>
    </div>
  );
}

async function CorpLists() {
  const { generatedAt, lists } = await getToplists();
  return (
    <Tabs defaultValue="independent">
      <TabsList>
        <TabsTrigger value="independent">Independent</TabsTrigger>
        <TabsTrigger value="allied">In an alliance</TabsTrigger>
      </TabsList>
      {(["independent", "allied"] as const).map((group) => (
        <TabsContent key={group} value={group} className="mt-4">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {LISTS.map((l) => (
              <Toplist
                key={l.key}
                kind="corporation"
                title={l.title}
                description={l.description}
                metric={l.metric}
                emptyHint={l.empty}
                rows={lists[`corp:${group}:${l.key}`]}
              />
            ))}
          </div>
        </TabsContent>
      ))}
      {generatedAt && (
        <p className="mt-4 text-xs text-muted-foreground">
          Generated <TimeAgo ts={Date.parse(generatedAt) / 1000} />
        </p>
      )}
    </Tabs>
  );
}
