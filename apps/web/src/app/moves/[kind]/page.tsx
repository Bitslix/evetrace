import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type CSSProperties, Suspense } from "react";
import { EntityImage } from "@/components/entity/entity-image";
import { entityHref } from "@/components/entity/entity-link";
import { MoveBoard } from "@/components/moves/move-board";
import { Photo } from "@/components/photo";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getMovePage,
  getMoveSummary,
  type Hotspot,
  isMoveKind,
  MOVE_KINDS,
  MOVE_WINDOWS,
  type MoveKind,
  type MoveWindow,
  moveQuery,
  refreshIncomplete,
} from "@/lib/data/moves";
import { fmtNum } from "@/lib/format";
import { MOVE_COPY, VETERAN_YEARS, YOUNG_DAYS } from "@/lib/move-kinds";
import { pageMetadata } from "@/lib/seo";
import { BATTLESHIPS, CAPSULES, type ShipPool, STARTER_SHIPS, TITANS } from "@/lib/ships";
import { cn } from "@/lib/utils";

const KIND: Record<
  MoveKind,
  {
    tab: string;
    title: string;
    lede: string;
    ships: ShipPool;
    hot: [title: string, unit: string];
  }
> = {
  corporations: {
    tab: "Corporation changes",
    ...MOVE_COPY["corporations"],
    ships: BATTLESHIPS,
    hot: ["Most joined player corporations", "joined"],
  },
  alliances: {
    tab: "Alliance changes",
    ...MOVE_COPY["alliances"],
    ships: TITANS,
    hot: ["Alliances gaining the most corporations", "corps in"],
  },
  biomassed: {
    tab: "Biomassed",
    ...MOVE_COPY["biomassed"],
    ships: CAPSULES,
    hot: ["Corporations losing the most characters", "biomassed"],
  },
  "new-corporations": {
    tab: "New corporations",
    ...MOVE_COPY["new-corporations"],
    ships: STARTER_SHIPS,
    hot: ["Alliances taking in new corporations", "new corps"],
  },
};

const i = (n: number) => ({ "--i": n }) as CSSProperties;

const WINDOW_LABEL: Record<MoveWindow, string> = { 1: "24 hours", 7: "7 days", 30: "30 days" };

export function generateStaticParams() {
  return MOVE_KINDS.map((kind) => ({ kind }));
}

export async function generateMetadata({ params }: PageProps<"/moves/[kind]">): Promise<Metadata> {
  const { kind } = await params;
  if (!isMoveKind(kind)) return { title: "Movements" };
  return pageMetadata({
    title: MOVE_COPY[kind].title,
    description: MOVE_COPY[kind].lede,
    path: `/moves/${kind}`,
  });
}

export default function Page({ params, searchParams }: PageProps<"/moves/[kind]">) {
  return (
    <Suspense fallback={<Skeleton className="h-[70vh] w-full" />}>
      <MovesView params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function MovesView({
  params,
  searchParams,
}: {
  params: PageProps<"/moves/[kind]">["params"];
  searchParams: PageProps<"/moves/[kind]">["searchParams"];
}) {
  const { kind } = await params;
  // The proxy already answered unknown lists with a 404; this only guards direct renders.
  if (!isMoveKind(kind)) notFound();
  const q = moveQuery(kind, await searchParams);
  const { days, playerOnly, hideYoung } = q;
  const [summary, first] = await Promise.all([getMoveSummary(q), getMovePage(q, null)]);
  // Job inserts and "today" on the board must stay out of the static shell.
  await io();
  const now = Math.floor(Date.now() / 1000);
  refreshIncomplete(first, summary.hotspots);

  // Player corporations only is the default; ?npc=1 adds NPC-to-NPC shuffles. Characters of every
  // age are the default; ?young=0 hides the new ones.
  const href = (k: MoveKind, d: MoveWindow, p = playerOnly, y = hideYoung) =>
    `/moves/${k}?days=${d}${k === "corporations" ? `${p ? "" : "&npc=1"}${y ? "&young=0" : ""}` : ""}`;

  return (
    <div className="flex flex-col gap-board">
      <header className="grid gap-board lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-6 lg:col-span-7">
          <div className="rise flex flex-col gap-4" style={i(0)}>
            <p className="text-sm text-muted-foreground">
              <Link href="/" className="hover:text-primary">
                Board
              </Link>{" "}
              / Who moved
            </p>
            <h1 className="display text-[clamp(2.75rem,6.4cqi,9rem)]">{KIND[kind].title}</h1>
            <p className="max-w-[60ch] text-lg text-muted-foreground">{KIND[kind].lede}</p>
          </div>
          <p className="rise flex flex-wrap items-baseline gap-x-4 gap-y-1" style={i(1)}>
            <span className="text-[clamp(3.5rem,7cqi,10rem)] leading-none font-medium tracking-tight tabular-nums">
              {fmtNum(summary.total)}
            </span>
            <span className="text-lg text-muted-foreground">
              in the last {WINDOW_LABEL[days]}
              {kind === "corporations" && playerOnly && <> · involving a player corporation</>}
              {kind === "corporations" && hideYoung && <> · characters over {YOUNG_DAYS} days old</>}
              {kind === "biomassed" && summary.veterans ? (
                <>
                  {" "}
                  ·{" "}
                  <span className="font-medium text-amber-700 dark:text-amber-300">
                    {fmtNum(summary.veterans)} over {VETERAN_YEARS} years old
                  </span>
                </>
              ) : null}
            </span>
          </p>
        </div>
        <Photo
          pool={KIND[kind].ships}
          priority
          index={2}
          className="aspect-[16/10] lg:col-span-5 lg:aspect-auto lg:min-h-[clamp(18rem,24cqi,32rem)]"
        />
      </header>

      <nav aria-label="Movement lists" className="flex flex-wrap gap-2">
        {MOVE_KINDS.map((k) => (
          <Link
            key={k}
            href={href(k, days)}
            aria-current={k === kind ? "page" : undefined}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm transition-colors",
              k === kind ? "bg-primary text-primary-foreground" : "bg-card hover:bg-muted",
            )}
          >
            {KIND[k].tab}
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-card px-4 py-3">
        <p className="text-muted-foreground">Period</p>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {MOVE_WINDOWS.map((d) => (
            <Link
              key={d}
              href={href(kind, d)}
              aria-current={d === days ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 tabular-nums",
                d === days ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {WINDOW_LABEL[d]}
            </Link>
          ))}
          {kind === "corporations" && (
            <Link
              href={href(kind, days, !playerOnly)}
              aria-pressed={playerOnly}
              className={cn(
                "rounded-md px-2.5 py-1 sm:ml-2",
                playerOnly ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Player corporations only
            </Link>
          )}
          {kind === "corporations" && (
            <Link
              href={href(kind, days, playerOnly, !hideYoung)}
              aria-pressed={hideYoung}
              title={`Hide characters younger than ${YOUNG_DAYS} days`}
              className={cn(
                "rounded-md px-2.5 py-1",
                hideYoung ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
              )}
            >
              Hide new characters
            </Link>
          )}
        </div>
      </div>

      {summary.hotspots.length > 0 && (
        <Hotspots hotspots={summary.hotspots} title={KIND[kind].hot[0]} unit={KIND[kind].hot[1]} />
      )}

      <div className="rise" style={i(3)}>
        <MoveBoard
          key={`${kind}:${days}:${playerOnly}:${hideYoung}`}
          initial={first}
          query={q}
          total={summary.total}
          now={now}
        />
      </div>
    </div>
  );
}

function Hotspots({ hotspots, title, unit }: { hotspots: Hotspot[]; title: string; unit: string }) {
  return (
    <section aria-labelledby="hot-title" className="flex flex-col gap-4">
      <h2 id="hot-title" className="text-xl font-medium">
        {title}
      </h2>
      <ol className="grid gap-board sm:grid-cols-2 xl:grid-cols-3">
        {hotspots.map((h, n) => (
          <li key={`${h.kind}:${h.id}`} className="rise" style={i(n + 3)}>
            <Link
              href={entityHref(h.kind, h.id)}
              className="group flex h-full items-center gap-4 rounded-lg bg-card p-3 transition-colors hover:bg-muted"
            >
              <EntityImage kind={h.kind} id={h.id} size={64} className="size-16 shrink-0 rounded-md" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium group-hover:text-primary">{h.name ?? `#${h.id}`}</span>
                {h.ticker && <span className="text-sm text-muted-foreground">[{h.ticker}]</span>}
              </span>
              <span className="flex shrink-0 flex-col items-end">
                <span className="text-3xl leading-none font-medium tabular-nums">{fmtNum(h.n)}</span>
                <span className="text-sm text-muted-foreground">{unit}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
