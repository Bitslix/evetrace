import { HOPPER_LABEL, type HopperLevel, hopperHint } from "@evetrace/analysis";
import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Suspense } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntityImage } from "@/components/entity/entity-image";
import { DepartureBoard } from "@/components/home/departure-board";
import { HeroSearch } from "@/components/home/hero-search";
import { Fresh, LiveRefresh, LiveValue } from "@/components/home/live";
import { Photo } from "@/components/photo";
import { SecStatus } from "@/components/sec-status";
import { Delta } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  type BoardAllianceMove,
  type BoardMove,
  type BoardMover,
  getBoard,
  getDashboard,
  getToplists,
  type NewPilot,
  type ToplistRow,
} from "@/lib/data/dashboard";
import { fmtDate, fmtNum } from "@/lib/format";
import { pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

export const metadata: Metadata = {
  ...pageMetadata({ description: SITE_DESCRIPTION, path: "/" }),
  title: { absolute: "EvETrace · Background checks for EVE Online" },
};

const i = (n: number) => ({ "--i": n }) as CSSProperties;

/** Official renders from the EVE image server, used as the board's photographs. */

export default function Home() {
  return (
    <div className="flex flex-col gap-[clamp(5rem,6cqi,8rem)]">
      <Suspense fallback={<Skeleton className="h-[70svh] w-full rounded-lg" />}>
        <Hero />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-[50svh] w-full rounded-lg" />}>
        <Movement />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-[80svh] w-full rounded-lg" />}>
        <Rankings />
      </Suspense>
    </div>
  );
}

/* ------------------------------------------------------------------ hero: name band and rails */

async function Hero() {
  const [{ counts, status }, { moves, allianceMoves, pick, mover }] = await Promise.all([
    getDashboard(),
    getBoard(),
  ]);

  const facts = [
    {
      // One line like the other labels, so all four figures sit at the same height.
      label: status?.online ? "Pilots online" : status ? "Tranquility offline" : "Status unknown",
      title: status?.online ? "Pilots online on Tranquility" : "Tranquility status unknown",
      value: status?.online ? fmtNum(status.players) : "–",
      color: "var(--sec-10)",
    },
    { label: "Characters tracked", title: undefined, value: fmtNum(counts.chars), color: "var(--sec-08)" },
    { label: "Corporations", title: undefined, value: fmtNum(counts.corps), color: "var(--sec-05)" },
    { label: "Alliances", title: undefined, value: fmtNum(counts.allis), color: "var(--sec-03)" },
  ];

  return (
    <section aria-labelledby="hero-title" className="flex flex-col gap-board">
      {/* One grid, so the statement and the figures share a row (and a bottom edge), and the
          photograph and the search share the next. The left rail spans both. On small screens the
          order is: statement, photo, search, figures, latest mover. */}
      <div className="grid gap-board lg:grid-cols-12 lg:grid-rows-[auto_1fr]">
        {/* left rail: the latest pilot to change corporation, with a first read on them */}
        <div className="order-5 flex flex-col gap-board lg:col-span-3 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {pick && <LatestMover key={pick.record_id} m={pick} d={mover} />}
        </div>

        {/* centre, top: the statement */}
        <div
          className="rise order-1 rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)] lg:col-span-6 lg:col-start-4 lg:row-start-1"
          style={i(0)}
        >
          <h1 id="hero-title" className="display text-[clamp(2.5rem,4.3cqi,7.5rem)]">
            Who’s behind <br />
            <span className="text-primary">that name?</span>
          </h1>
          <p className="mt-[clamp(1rem,1.6cqi,2rem)] max-w-[52ch] text-lg text-muted-foreground">
            Employment records, timelines, killmail activity and possible alts for every capsuleer,
            corporation and alliance in New Eden.
          </p>
        </div>

        {/* right, top: figures in New Eden's security colours, two equal rows */}
        <div className="order-4 grid grid-cols-2 gap-board lg:col-span-3 lg:col-start-10 lg:row-start-1 lg:grid-rows-2">
          {facts.map((f, n) => (
            <div
              key={f.label}
              title={f.title}
              className="rise flex min-h-[clamp(6.5rem,8cqi,11rem)] flex-col justify-end gap-2 rounded-lg p-[clamp(0.75rem,1cqi,1.25rem)] text-[#0b0d10]"
              style={{ ...i(n + 1), backgroundColor: f.color }}
            >
              <div className="text-[clamp(1.5rem,2cqi,3rem)] leading-none font-medium tracking-tight">
                <LiveValue value={f.value} />
              </div>
              <div className="truncate text-sm leading-snug font-medium">{f.label}</div>
            </div>
          ))}
        </div>

        {/* centre, bottom: the photograph */}
        <Photo
          typeId={34325}
          alt="Sisters of EVE logistics station"
          caption="Sisters of EVE station"
          className="order-2 aspect-[16/9] lg:col-span-6 lg:col-start-4 lg:row-start-2 lg:aspect-auto lg:min-h-[clamp(16rem,30cqi,40rem)]"
          priority
          index={2}
        />

        {/* right, bottom: the live search */}
        <div
          className="rise order-3 rounded-lg bg-primary p-[clamp(1rem,1.4cqi,2rem)] text-primary-foreground lg:col-span-3 lg:col-start-10 lg:row-start-2"
          style={i(5)}
        >
          <HeroSearch />
        </div>
      </div>
      <MoveTicker moves={moves} allianceMoves={allianceMoves} />
    </section>
  );
}

/** Same tones as the dossier header: neutral, amber, red. */
const HOPPER_BADGE: Record<HopperLevel, string> = {
  possible: "",
  hopper: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  serial: "bg-red-500/15 text-red-700 dark:text-red-300",
};

function LatestMover({ m, d }: { m: BoardMove; d: BoardMover | null }) {
  const hopper = d?.hopper ?? null;
  return (
    <>
      <Link
        href={`/character/${m.character_id}`}
        className="rise group relative block overflow-hidden rounded-lg bg-card"
        style={i(1)}
      >
        <EntityImage
          kind="character"
          id={m.character_id}
          size={256}
          alt={m.character_name ?? ""}
          eager
          className="aspect-square size-full rounded-none object-top transition-transform duration-700 group-hover:scale-105"
        />
        <span className="absolute bottom-2 left-2 rounded-md bg-background px-2 py-1 text-sm font-medium">
          Latest move
        </span>
      </Link>
      <div
        className="rise flex flex-1 flex-col gap-4 rounded-lg bg-card p-[clamp(1rem,1.2cqi,1.5rem)]"
        style={i(3)}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/character/${m.character_id}`} className="text-xl font-medium hover:underline">
            {m.character_name}
          </Link>
          {hopper && (
            <Badge variant="outline" title={hopperHint(hopper)} className={HOPPER_BADGE[hopper.level]}>
              {HOPPER_LABEL[hopper.level]}
            </Badge>
          )}
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
          {m.prev_corporation_id && (
            <>
              <dt className="text-muted-foreground">Left</dt>
              <dd className="truncate">
                <Link href={`/corporation/${m.prev_corporation_id}`} className="hover:underline">
                  {m.prev_corp_name}
                </Link>
              </dd>
            </>
          )}
          <dt className="text-muted-foreground">Joined</dt>
          <dd className="truncate">
            <Link href={`/corporation/${m.corporation_id}`} className="font-medium hover:underline">
              {m.corp_name}
            </Link>{" "}
            {m.corp_ticker && <span className="text-primary">[{m.corp_ticker}]</span>}
          </dd>
          <dt className="text-muted-foreground">When</dt>
          <dd>
            <TimeAgo ts={m.start_date} />
          </dd>
        </dl>
        {d && (
          <dl className="mt-auto grid grid-cols-2 gap-board">
            <MoverFact label="Security status">
              <SecStatus value={d.security_status} />
            </MoverFact>
            <MoverFact label="Born">{d.birthday ? fmtDate(d.birthday) : "–"}</MoverFact>
            <MoverFact label="Kills / losses">
              <span className="text-emerald-700 dark:text-emerald-400">{fmtNum(d.kills)}</span>
              {" / "}
              <span className="text-red-700 dark:text-red-400">{fmtNum(d.losses)}</span>
            </MoverFact>
            <MoverFact
              label={
                hopper?.reason === "recent"
                  ? `Corporations · ${hopper.recent} this year`
                  : hopper
                    ? `Corporations · ${hopper.corps} player`
                    : "Corporations"
              }
            >
              {fmtNum(d.corps)}
            </MoverFact>
            <MoverFact label="Last killmail" wide>
              {d.last_killmail_at ? <TimeAgo ts={d.last_killmail_at} /> : "none seen"}
            </MoverFact>
          </dl>
        )}
      </div>
    </>
  );
}

function MoverFact({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-md bg-muted/60 px-3 py-2 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/**
 * Real moves, scrolling under the hero: pilots changing corporation and corporations changing
 * alliance, newest first. Every name is a link; hovering pauses the band so it can be clicked.
 */
function MoveTicker({ moves, allianceMoves }: { moves: BoardMove[]; allianceMoves: BoardAllianceMove[] }) {
  type Item =
    | { kind: "char"; t: number; key: string; m: BoardMove }
    | { kind: "alli"; t: number; key: string; a: BoardAllianceMove };
  const items: Item[] = [
    ...moves.slice(0, 14).map((m) => ({ kind: "char" as const, t: m.start_date, key: `c${m.record_id}`, m })),
    ...allianceMoves
      .slice(0, 8)
      .map((a) => ({ kind: "alli" as const, t: a.start_date, key: `a${a.record_id}`, a })),
  ].sort((x, y) => y.t - x.t);
  if (items.length < 4)
    return (
      <div className="flex justify-end">
        <LiveRefresh />
      </div>
    );

  const link = "font-medium underline-offset-4 hover:text-primary hover:underline";
  const row = (copy: boolean) => (
    <ul aria-hidden={copy || undefined} className="flex shrink-0 items-center">
      {items.map((it, n) => {
        const tab = copy ? -1 : undefined;
        return (
          <Fresh as="li" key={it.key} className="flex items-center gap-3 px-5 whitespace-nowrap">
            <span
              aria-hidden
              className="size-3 rounded-[2px]"
              style={{ backgroundColor: `var(--sec-${String(10 - (n % 11)).padStart(2, "0")})` }}
            />
            {it.kind === "char" ? (
              <>
                <Link href={`/character/${it.m.character_id}`} tabIndex={tab} className={link}>
                  {it.m.character_name}
                </Link>
                <span className="text-muted-foreground">joined</span>
                <Link href={`/corporation/${it.m.corporation_id}`} tabIndex={tab} className={link}>
                  {it.m.corp_ticker ? `[${it.m.corp_ticker}]` : it.m.corp_name}
                </Link>
              </>
            ) : (
              <>
                <Link href={`/corporation/${it.a.corporation_id}`} tabIndex={tab} className={link}>
                  {it.a.corp_name}
                </Link>
                {it.a.alliance_id ? (
                  <>
                    <span className="text-muted-foreground">joined alliance</span>
                    <Link href={`/alliance/${it.a.alliance_id}`} tabIndex={tab} className={link}>
                      {it.a.alli_ticker ? `<${it.a.alli_ticker}>` : it.a.alli_name}
                    </Link>
                  </>
                ) : it.a.prev_alliance_id ? (
                  <>
                    <span className="text-muted-foreground">left alliance</span>
                    <Link href={`/alliance/${it.a.prev_alliance_id}`} tabIndex={tab} className={link}>
                      {it.a.prev_alli_ticker ? `<${it.a.prev_alli_ticker}>` : it.a.prev_alli_name}
                    </Link>
                  </>
                ) : (
                  <span className="text-muted-foreground">left its alliance</span>
                )}
              </>
            )}
          </Fresh>
        );
      })}
    </ul>
  );
  return (
    <section
      aria-label="Latest corporation and alliance moves"
      className="flex items-center overflow-hidden rounded-lg bg-card text-xl"
    >
      <div className="z-10 self-stretch border-r border-border bg-card px-4 py-3 flex items-center">
        <LiveRefresh />
      </div>
      <div className="min-w-0 flex-1 overflow-hidden py-3">
        <div
          className="marquee flex w-max hover:[animation-play-state:paused] focus-within:[animation-play-state:paused]"
          style={{ "--marquee-duration": "110s" } as CSSProperties}
        >
          {row(false)}
          {row(true)}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ movement: photograph with figure tiles */

async function Movement() {
  const { figures } = await getBoard();
  const tiles = [
    {
      label: "Corporation changes in 24 hours",
      value: fmtNum(figures.corpMoves24h),
      href: "/moves/corporations?days=1",
    },
    {
      label: "Corporations changing alliance in 7 days",
      value: fmtNum(figures.allianceMoves7d),
      href: "/moves/alliances?days=7",
    },
    {
      label: "Characters biomassed in 7 days",
      value: fmtNum(figures.biomassed7d),
      href: "/moves/biomassed?days=7",
    },
    {
      label: "New player corporations in 7 days",
      value: fmtNum(figures.newCorps7d),
      href: "/moves/new-corporations?days=7",
    },
  ];
  return (
    <section aria-labelledby="move-title" className="flex flex-col gap-board">
      <SectionTitle id="move-title">Who moved this week</SectionTitle>
      <div className="grid gap-board lg:grid-cols-12">
        <Photo
          typeId={23913}
          alt="Nyx-class supercarrier"
          caption="Nyx supercarrier"
          className="aspect-[16/10] lg:col-span-5 lg:aspect-auto lg:min-h-[clamp(18rem,26cqi,36rem)]"
          index={0}
        />
        <div className="grid grid-cols-2 gap-board lg:col-span-7">
          {tiles.map((f, n) => (
            <Link
              key={f.label}
              href={f.href}
              className={`rise group relative flex flex-col justify-end gap-3 rounded-lg p-[clamp(1rem,1.4cqi,2rem)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${
                n === 0 ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card hover:bg-muted"
              }`}
              style={i(n + 1)}
            >
              <span
                aria-hidden
                className={`absolute top-[clamp(1rem,1.4cqi,2rem)] right-[clamp(1rem,1.4cqi,2rem)] text-xl transition-transform group-hover:translate-x-1 ${
                  n === 0 ? "" : "text-muted-foreground group-hover:text-primary"
                }`}
              >
                →
              </span>
              <div className="text-[clamp(2.25rem,4cqi,6.5rem)] leading-none font-medium tracking-tight">
                <LiveValue value={f.value} />
              </div>
              <div className={n === 0 ? "font-medium" : "text-muted-foreground"}>{f.label}</div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ rankings and the departure board */

const LISTS: { key: string; label: string; hint: string; metric: "members" | "delta" | "sec" }[] = [
  { key: "alli:biggest", label: "Biggest", hint: "By tracked members", metric: "members" },
  { key: "alli:growing", label: "Growing", hint: "Members gained in 7 days", metric: "delta" },
  { key: "alli:shrinking", label: "Shrinking", hint: "Members lost in 7 days", metric: "delta" },
  { key: "alli:pirate", label: "Pirates", hint: "Lowest average security status", metric: "sec" },
  { key: "alli:carebear", label: "Carebears", hint: "Highest average security status", metric: "sec" },
  { key: "alli:newest", label: "Newest", hint: "Most recently founded", metric: "members" },
];

async function Rankings() {
  const [{ lists }, { moves, newPilots }] = await Promise.all([getToplists(), getBoard()]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-[clamp(5rem,6cqi,8rem)] wall:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] wall:gap-board">
      <section aria-labelledby="rank-title" className="flex flex-col gap-board">
        <SectionTitle
          id="rank-title"
          aside={
            <Link href="/alli" className="text-primary hover:underline">
              All rankings
            </Link>
          }
        >
          Alliance rankings
        </SectionTitle>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-board lg:grid-cols-12">
          <Photo
            typeId={3764}
            alt="Leviathan-class titan"
            caption="Leviathan titan"
            className="hidden lg:col-span-4 lg:block lg:min-h-[32rem] wall:hidden"
            index={0}
          />
          <Tabs defaultValue={LISTS[0].key} className="gap-board lg:col-span-8 wall:col-span-12">
            <TabsList className="h-auto! w-full flex-wrap justify-start gap-1 bg-transparent p-0">
              {LISTS.map((l) => (
                <TabsTrigger
                  key={l.key}
                  value={l.key}
                  className="h-11 flex-none rounded-md bg-card px-4 text-base data-active:bg-primary! data-active:text-primary-foreground! dark:data-active:border-transparent"
                >
                  {l.label}
                </TabsTrigger>
              ))}
              <TabsTrigger
                value="new-pilots"
                className="h-11 flex-none rounded-md bg-card px-4 text-base data-active:bg-primary! data-active:text-primary-foreground! dark:data-active:border-transparent"
              >
                New pilots
              </TabsTrigger>
            </TabsList>
            {/* Fills the row down to the photo's height, so short or empty lists do not leave a gap. */}
            <div className="flex flex-1 flex-col">
              {LISTS.map((l) => (
                <TabsContent
                  key={l.key}
                  value={l.key}
                  forceMount
                  className="flex flex-col data-[state=inactive]:hidden"
                >
                  <RankList hint={l.hint} metric={l.metric} rows={lists[l.key]} />
                </TabsContent>
              ))}
              <TabsContent
                value="new-pilots"
                forceMount
                className="flex flex-col data-[state=inactive]:hidden"
              >
                <NewPilotList rows={newPilots} />
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </section>

      <section aria-labelledby="dep-title" className="flex flex-col gap-board">
        <SectionTitle
          id="dep-title"
          aside={<span className="text-muted-foreground">Latest corporation joins</span>}
        >
          Departures
        </SectionTitle>
        <DepartureBoard moves={moves.slice(0, 14)} />
      </section>
    </div>
  );
}

function RankList({
  hint,
  metric,
  rows,
}: {
  hint: string;
  metric: "members" | "delta" | "sec";
  rows: ToplistRow[] | undefined;
}) {
  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-lg bg-card">
      <h3 className="px-4 pt-4 pb-3 text-xl font-medium">{hint}</h3>
      {!rows || rows.length === 0 ? (
        <EmptyState size="lg" className="flex-1 pb-16">
          {metric === "delta"
            ? "Gains and losses are measured from daily member counts. They show up once a week of counts has been recorded."
            : "The worker rebuilds these rankings every two hours as it collects data."}
        </EmptyState>
      ) : (
        <ol>
          {rows.map((r, n) => (
            <li key={r.id} className={n % 2 ? "" : "bg-muted/60"}>
              <Link
                href={`/alliance/${r.id}`}
                className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-accent"
              >
                <span className="w-6 shrink-0 text-right text-muted-foreground tabular-nums">{n + 1}</span>
                <EntityImage kind="alliance" id={r.id} size={32} className="size-8" />
                <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                {r.ticker && (
                  <span className="hidden shrink-0 text-muted-foreground sm:inline">[{r.ticker}]</span>
                )}
                <span className="w-24 shrink-0 text-right">
                  {metric === "delta" ? (
                    <Delta value={r.delta} />
                  ) : metric === "sec" ? (
                    <SecStatus value={r.sec} className="justify-end" />
                  ) : (
                    <span className="tabular-nums">{fmtNum(r.members)}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Characters just created: kept off the departure board, since a first corp is not a move. */
function NewPilotList({ rows }: { rows: NewPilot[] }) {
  return (
    <div className="flex flex-1 flex-col overflow-hidden rounded-lg bg-card">
      <h3 className="px-4 pt-4 pb-3 text-xl font-medium">Characters just created</h3>
      {rows.length === 0 ? (
        <EmptyState size="lg" className="flex-1 pb-16">
          New characters show up here as the worker discovers them.
        </EmptyState>
      ) : (
        <ol>
          {rows.map((r, n) => (
            <li key={r.record_id} className={n % 2 ? "" : "bg-muted/60"}>
              <Link
                href={`/character/${r.character_id}`}
                className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-accent"
              >
                <EntityImage kind="character" id={r.character_id} size={32} className="size-8" />
                <span className="min-w-0 flex-1 truncate font-medium">{r.character_name}</span>
                <span
                  className="hidden min-w-0 max-w-[45%] shrink truncate text-muted-foreground sm:inline"
                  title={r.corp_name ?? undefined}
                >
                  {r.corp_ticker ? `[${r.corp_ticker}] ` : ""}
                  {r.corp_name}
                </span>
                <TimeAgo ts={r.start_date} className="w-24 shrink-0 text-right text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ shared bits */

function SectionTitle({ id, children, aside }: { id: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <h2 id={id} className="display text-[clamp(2.25rem,4.4cqi,6.5rem)]">
        {children}
      </h2>
      {aside && <div className="pb-1 text-lg">{aside}</div>}
    </div>
  );
}
