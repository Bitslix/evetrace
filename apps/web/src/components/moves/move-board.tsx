"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { EntityImage, type EntityKind } from "@/components/entity/entity-image";
import { SecStatus } from "@/components/sec-status";
import type { MovePage, MoveQuery } from "@/lib/data/moves";
import { fmtDate, fmtDateTime, fmtDuration, fmtNum } from "@/lib/format";
import { VETERAN_SECONDS, VETERAN_YEARS } from "@/lib/move-kinds";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ time on the board (UTC, EVE time) */

const DAY = 86_400;
const dayLabel = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

function clock(ts: number): string {
  const d = new Date(ts * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function day(ts: number, now: number): string {
  const diff = Math.floor(now / DAY) - Math.floor(ts / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return dayLabel.format(new Date(ts * 1000));
}

/* ------------------------------------------------------------------ one row, whatever the list */

interface Column {
  label: string;
  /** Columns hidden on narrow screens; the grid then falls back to time · main · last. */
  wide?: boolean;
  align?: "right";
}

interface BoardRow {
  key: string;
  t: number;
  cells: ReactNode[];
  detail: ReactNode;
}

interface Board {
  columns: Column[];
  /** grid-template-columns from md up; below md it is always time · main · last. */
  template: string;
  rows: BoardRow[];
}

const name = (n: string | null | undefined, id: number | null | undefined) => n ?? (id ? `#${id}` : "—");
const tagged = (ticker: string | null | undefined, n: string | null | undefined, id?: number | null) =>
  ticker ? `[${ticker}] ${name(n, id)}` : name(n, id);
const age = (from: number | null, to: number) => (from ? fmtDuration(Math.max(0, to - from)) : "–");

function Entity({
  kind,
  id,
  label,
  strong,
}: {
  kind: EntityKind;
  id: number;
  label: string;
  strong?: boolean;
}) {
  return (
    <Link
      href={`/${kind}/${id}`}
      className={cn("flex min-w-0 items-center gap-2 hover:underline", strong && "font-medium")}
    >
      <EntityImage kind={kind} id={id} size={40} className="size-10 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}

function Detail({
  image,
  path,
  meta,
  dossier,
}: {
  image: { kind: EntityKind; id: number; alt: string };
  path: ReactNode;
  meta: ReactNode;
  dossier: { kind: EntityKind; id: number };
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 pt-1 pb-4">
      <EntityImage kind={image.kind} id={image.id} size={96} alt={image.alt} className="size-24" />
      <div className="flex min-w-[min(100%,16rem)] flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-3">{path}</div>
        <div className="opacity-80">{meta}</div>
      </div>
      <Link
        href={`/${dossier.kind}/${dossier.id}`}
        className="ml-auto flex items-center gap-2 rounded-md bg-primary-foreground px-4 py-2 font-medium text-primary transition-opacity hover:opacity-90"
      >
        Open dossier <ArrowRightIcon className="size-4" />
      </Link>
    </div>
  );
}

const To = () => <ArrowRightIcon className="size-5 shrink-0" aria-label="to" />;

const YEAR = 365.25 * DAY;
const isVeteran = (birthday: number | null, at: number) => !!birthday && at - birthday >= VETERAN_SECONDS;

/** Marks a biomassed character that existed VETERAN_YEARS or longer: such a deletion is rarely casual. */
function VeteranBadge({ years }: { years: number }) {
  return (
    <span
      data-ui="veteran-badge"
      title={`Existed ${years} years before it was biomassed. Deleting a character this old is rare and seldom without reason.`}
      className="shrink-0 rounded-sm bg-amber-500/20 px-1.5 py-0.5 text-[0.7rem] font-semibold tracking-wide text-amber-800 uppercase dark:text-amber-300 in-aria-expanded:bg-primary-foreground in-aria-expanded:text-primary"
    >
      {years}y veteran
    </span>
  );
}

function board(page: MovePage, now: number): Board {
  switch (page.kind) {
    case "corporations":
      return {
        columns: [
          { label: "Time UTC" },
          { label: "Pilot" },
          { label: "Age", wide: true },
          { label: "Sec", wide: true },
          { label: "From", wide: true },
          { label: "To" },
          { label: "Corp type", wide: true, align: "right" },
        ],
        template: "5.5rem minmax(0,1.3fr) 5rem 4rem minmax(0,1fr) minmax(0,1fr) 6rem",
        rows: page.rows.map((r) => ({
          key: `c${r.record_id}`,
          t: r.start_date,
          cells: [
            r.character_name ?? `#${r.character_id}`,
            age(r.birthday, now),
            <SecStatus key="sec" value={r.security_status} />,
            r.prev_corporation_id
              ? tagged(r.prev_corp_ticker, r.prev_corp_name, r.prev_corporation_id)
              : "first corp",
            tagged(r.corp_ticker, r.corp_name, r.corporation_id),
            r.corp_is_npc ? "NPC" : "Player",
          ],
          detail: (
            <Detail
              image={{ kind: "character", id: r.character_id, alt: r.character_name ?? "" }}
              path={
                <>
                  {r.prev_corporation_id && (
                    <>
                      <Entity
                        kind="corporation"
                        id={r.prev_corporation_id}
                        label={name(r.prev_corp_name, r.prev_corporation_id)}
                      />
                      <To />
                    </>
                  )}
                  <Entity
                    kind="corporation"
                    id={r.corporation_id}
                    label={name(r.corp_name, r.corporation_id)}
                    strong
                  />
                </>
              }
              meta={
                <>
                  on {fmtDate(r.start_date)} · character age {age(r.birthday, now)} · sec{" "}
                  <SecStatus value={r.security_status} />
                </>
              }
              dossier={{ kind: "character", id: r.character_id }}
            />
          ),
        })),
      };
    case "alliances":
      return {
        columns: [
          { label: "Time UTC" },
          { label: "Corporation" },
          { label: "Members", wide: true, align: "right" },
          { label: "From", wide: true },
          { label: "To" },
        ],
        template: "5.5rem minmax(0,1.3fr) 6rem minmax(0,1fr) minmax(0,1fr)",
        rows: page.rows.map((r) => ({
          key: `a${r.corporation_id}.${r.record_id}`,
          t: r.start_date,
          cells: [
            tagged(r.corp_ticker, r.corp_name, r.corporation_id),
            fmtNum(r.members),
            r.prev_alliance_id
              ? tagged(r.prev_alli_ticker, r.prev_alli_name, r.prev_alliance_id)
              : "no alliance",
            r.alliance_id ? tagged(r.alli_ticker, r.alli_name, r.alliance_id) : "left, no alliance",
          ],
          detail: (
            <Detail
              image={{ kind: "corporation", id: r.corporation_id, alt: r.corp_name ?? "" }}
              path={
                <>
                  {r.prev_alliance_id ? (
                    <Entity
                      kind="alliance"
                      id={r.prev_alliance_id}
                      label={name(r.prev_alli_name, r.prev_alliance_id)}
                    />
                  ) : (
                    <span>no alliance</span>
                  )}
                  <To />
                  {r.alliance_id ? (
                    <Entity
                      kind="alliance"
                      id={r.alliance_id}
                      label={name(r.alli_name, r.alliance_id)}
                      strong
                    />
                  ) : (
                    <span className="font-medium">no alliance</span>
                  )}
                </>
              }
              meta={
                <>
                  on {fmtDate(r.start_date)} · {fmtNum(r.members)} members
                </>
              }
              dossier={{ kind: "corporation", id: r.corporation_id }}
            />
          ),
        })),
      };
    case "biomassed":
      return {
        columns: [
          { label: "Time UTC" },
          { label: "Character" },
          { label: "Age", wide: true },
          { label: "Corporations", wide: true, align: "right" },
          { label: "Last corporation" },
        ],
        template: "5.5rem minmax(0,1.3fr) 6rem 7rem minmax(0,1.2fr)",
        rows: page.rows.map((r) => {
          const veteran = isVeteran(r.birthday, r.detected_at);
          const years = r.birthday ? Math.floor((r.detected_at - r.birthday) / YEAR) : 0;
          return {
            key: `b${r.id}`,
            t: r.detected_at,
            cells: [
              veteran ? (
                <span key="name" className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{r.character_name ?? `#${r.character_id}`}</span>
                  <VeteranBadge years={years} />
                </span>
              ) : (
                (r.character_name ?? `#${r.character_id}`)
              ),
              age(r.birthday, r.detected_at),
              fmtNum(r.corps),
              r.corporation_id ? tagged(r.corp_ticker, r.corp_name, r.corporation_id) : "—",
            ],
            detail: (
              <Detail
                image={{ kind: "character", id: r.character_id, alt: r.character_name ?? "" }}
                path={
                  r.corporation_id ? (
                    <>
                      <Entity
                        kind="corporation"
                        id={r.corporation_id}
                        label={name(r.corp_name, r.corporation_id)}
                      />
                      <To />
                      <span className="font-medium">Doomheim</span>
                    </>
                  ) : (
                    <span className="font-medium">Doomheim</span>
                  )
                }
                meta={
                  <>
                    detected {fmtDate(r.detected_at)} · existed {age(r.birthday, r.detected_at)} ·{" "}
                    {fmtNum(r.corps)} corporations
                    {veteran && (
                      <span className="mt-1 block">
                        Over {VETERAN_YEARS} years old: a deletion this late is rarely casual. Worth checking
                        the last corporation and the alts.
                      </span>
                    )}
                  </>
                }
                dossier={{ kind: "character", id: r.character_id }}
              />
            ),
          };
        }),
      };
    case "new-corporations":
      return {
        columns: [
          { label: "Time UTC" },
          { label: "Corporation" },
          { label: "Members", wide: true, align: "right" },
          { label: "CEO", wide: true },
          { label: "Alliance" },
        ],
        template: "5.5rem minmax(0,1.3fr) 6rem minmax(0,1fr) minmax(0,1fr)",
        rows: page.rows.map((r) => ({
          key: `n${r.id}`,
          t: r.date_founded,
          cells: [
            tagged(r.ticker, r.name, r.id),
            fmtNum(r.members),
            name(r.ceo_name, r.ceo_id),
            r.alliance_id ? tagged(r.alli_ticker, r.alli_name, r.alliance_id) : "none",
          ],
          detail: (
            <Detail
              image={{ kind: "corporation", id: r.id, alt: r.name ?? "" }}
              path={
                <>
                  {r.ceo_id && (
                    <Entity kind="character" id={r.ceo_id} label={`CEO ${name(r.ceo_name, r.ceo_id)}`} />
                  )}
                  {r.alliance_id && (
                    <Entity
                      kind="alliance"
                      id={r.alliance_id}
                      label={name(r.alli_name, r.alliance_id)}
                      strong
                    />
                  )}
                </>
              }
              meta={
                <>
                  founded {fmtDate(r.date_founded)} · {fmtNum(r.members)} members
                </>
              }
              dossier={{ kind: "corporation", id: r.id }}
            />
          ),
        })),
      };
  }
}

/**
 * Below md the grid is time · main · one more: the first column without `wide`, right-aligned.
 * From md up every column shows, left-aligned unless numeric.
 */
function cellClass(col: Column, lead: boolean): string {
  if (lead) return "truncate font-medium";
  if (col.wide)
    return cn("hidden truncate opacity-80 md:block", col.align === "right" && "text-right tabular-nums");
  return "truncate text-right font-medium md:text-left";
}

/* ------------------------------------------------------------------ the list with endless scroll */

function merge(a: MovePage, b: MovePage): MovePage {
  // Same list on both sides; the union only needs the rows concatenated.
  return { ...a, rows: [...a.rows, ...b.rows], next: b.next } as MovePage;
}

export function MoveBoard({
  initial,
  query,
  total,
  now,
}: {
  initial: MovePage;
  query: MoveQuery;
  total: number;
  now: number;
}) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const sentinel = useRef<HTMLDivElement>(null);

  const loadMore = useCallback(async () => {
    if (!data.next || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const sp = new URLSearchParams({ days: String(query.days), cursor: data.next });
      if (!query.playerOnly) sp.set("npc", "1");
      if (query.hideYoung) sp.set("young", "0");
      const res = await fetch(`/api/moves/${query.kind}?${sp}`);
      if (!res.ok) throw new Error(String(res.status));
      const page = (await res.json()) as MovePage;
      setData((d) => (d.next === data.next ? merge(d, page) : d));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [data.next, loading, query]);

  // Load the next page while the end of the list is still a screen away.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !data.next || failed) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore(), {
      rootMargin: "800px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [data.next, failed, loadMore]);

  const b = board(data, now);
  const openKey = open === undefined ? (b.rows[0]?.key ?? null) : open;
  const grid = cn("grid grid-cols-[3.5rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 px-4 md:gap-x-4");
  const tpl = { "--tpl": b.template } as CSSProperties;

  if (b.rows.length === 0) {
    return (
      <p data-ui="movement-table" className="rounded-lg bg-card p-6 text-muted-foreground">
        Nothing seen in this window yet. The worker only knows what it has crawled.
      </p>
    );
  }

  let lastDay = "";
  return (
    <div data-ui="movement-table" className="overflow-hidden rounded-lg bg-card" style={tpl}>
      <div className={cn(grid, "py-3 text-sm text-muted-foreground md:grid-cols-[var(--tpl)]")}>
        {b.columns.map((c, k) => (
          <span key={c.label} className={cn(cellClass(c, k <= 1), "font-normal opacity-100")}>
            {k === 0 ? (
              <>
                <span className="md:hidden">UTC</span>
                <span className="hidden md:inline">{c.label}</span>
              </>
            ) : (
              c.label
            )}
          </span>
        ))}
      </div>
      <ul>
        {b.rows.map((r, n) => {
          const isOpen = r.key === openKey;
          const label = day(r.t, now);
          const heading = label !== lastDay;
          lastDay = label;
          return (
            <li
              key={r.key}
              className={cn(n < 16 && "rise")}
              style={n < 16 ? ({ "--i": n + 3 } as CSSProperties) : undefined}
            >
              {heading && (
                <h3 className="bg-background/40 px-4 pt-4 pb-2 text-sm font-medium tracking-wide text-muted-foreground uppercase">
                  {label}
                </h3>
              )}
              <div className={isOpen ? "bg-primary text-primary-foreground" : n % 2 ? "" : "bg-muted/60"}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : r.key)}
                  className={cn(
                    grid,
                    "w-full py-2.5 text-left transition-colors hover:bg-primary/15 md:grid-cols-[var(--tpl)]",
                  )}
                >
                  <time
                    dateTime={new Date(r.t * 1000).toISOString()}
                    title={fmtDateTime(r.t)}
                    className="text-lg font-medium tabular-nums"
                  >
                    {clock(r.t)}
                  </time>
                  {r.cells.map((cell, k) => {
                    const col = b.columns[k + 1] as Column;
                    return (
                      <span key={col.label} className={cellClass(col, k === 0)}>
                        {cell}
                      </span>
                    );
                  })}
                </button>
                {isOpen && r.detail}
              </div>
            </li>
          );
        })}
      </ul>
      <div ref={sentinel} />
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-muted-foreground">
        <span className="tabular-nums">
          {fmtNum(b.rows.length)} of {fmtNum(total)} shown
        </span>
        {data.next && (
          <button
            type="button"
            onClick={loadMore}
            disabled={loading}
            className="rounded-md bg-muted px-3 py-1.5 text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-60"
          >
            {loading ? "Loading…" : failed ? "Loading failed, try again" : "Load more"}
          </button>
        )}
      </div>
    </div>
  );
}
