import type { Metadata } from "next";
import { Suspense } from "react";
import { TimeAgo } from "@/components/time-ago";
import { Toplist, type ToplistMetric } from "@/components/toplist";
import { Skeleton } from "@/components/ui/skeleton";
import { getToplists } from "@/lib/data/dashboard";
import { PAGE_COPY } from "@/lib/page-copy";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: PAGE_COPY.alli.title,
  description: PAGE_COPY.alli.text,
  path: PAGE_COPY.alli.path,
});

const DELTA_EMPTY =
  "Gains and losses are measured from daily member counts. They show up once a week of counts has been recorded.";

const LISTS: { key: string; title: string; description: string; metric?: ToplistMetric; empty?: string }[] = [
  { key: "biggest", title: "Biggest", description: "Most members" },
  { key: "most_corps", title: "Most corporations", description: "Number of member corps", metric: "corps" },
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
  { key: "newest", title: "Newest", description: "Recently founded, with member corps" },
  { key: "dead", title: "Dead", description: "No members or corps left", metric: "delta" },
];

export default function AlliancesPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Alliances</h1>
        <p className="text-muted-foreground">Rankings of alliances, rebuilt every two hours by the worker.</p>
      </div>
      <Suspense fallback={<Skeleton className="h-[600px] w-full" />}>
        <AlliLists />
      </Suspense>
    </div>
  );
}

async function AlliLists() {
  const { generatedAt, lists } = await getToplists();
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {LISTS.map((l) => (
          <Toplist
            key={l.key}
            kind="alliance"
            title={l.title}
            description={l.description}
            metric={l.metric}
            emptyHint={l.empty}
            rows={lists[`alli:${l.key}`]}
          />
        ))}
      </div>
      {generatedAt && (
        <p className="text-xs text-muted-foreground">
          Generated <TimeAgo ts={Date.parse(generatedAt) / 1000} />
        </p>
      )}
    </>
  );
}
