"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntityImage } from "@/components/entity/entity-image";
import { Fresh } from "@/components/home/live";
import type { BoardMove } from "@/lib/data/dashboard";
import { fmtDate, fmtDateTime } from "@/lib/format";

function clock(ts: number): string {
  const d = new Date(ts * 1000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * The employment record every capsuleer carries, read as a station departure board:
 * latest corp joins, one row open at a time. The newest departure is open; when a background
 * refresh brings a newer one it slides in on top and takes over, unless the reader has opened or
 * closed a row themselves.
 */
export function DepartureBoard({ moves }: { moves: BoardMove[] }) {
  // undefined: follow the newest move; a record id or null: the reader's own choice.
  const [choice, setChoice] = useState<number | null | undefined>(undefined);
  const newest = moves[0]?.record_id ?? null;
  const open = choice === undefined ? newest : choice;
  if (moves.length === 0) {
    return (
      <EmptyState title="No corporation moves yet" className="rounded-lg bg-card">
        Joins show up here as soon as the worker notices them.
      </EmptyState>
    );
  }
  return (
    <div data-ui="departure-board" className="overflow-hidden rounded-lg bg-card">
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] gap-x-4 px-4 py-3 text-sm text-muted-foreground md:grid-cols-[5.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]">
        <span>Time UTC</span>
        <span>Pilot</span>
        <span className="hidden md:block">From</span>
        <span className="text-right md:text-left">To</span>
        <span className="hidden text-right md:block">Corp type</span>
      </div>
      <ul>
        {moves.map((m, i) => {
          const isOpen = m.record_id === open;
          return (
            <Fresh
              as="li"
              key={m.record_id}
              freshClassName="slide-in"
              className={`transition-colors duration-500 ${isOpen ? "bg-primary text-primary-foreground" : i % 2 ? "" : "bg-muted/60"}`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() =>
                  // Opening the newest row hands control back to the board.
                  setChoice(isOpen ? null : m.record_id === newest ? undefined : m.record_id)
                }
                className="grid w-full grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-2.5 text-left transition-colors hover:bg-primary/15 md:grid-cols-[5.5rem_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]"
              >
                <time
                  dateTime={new Date(m.start_date * 1000).toISOString()}
                  title={fmtDateTime(m.start_date)}
                  className="text-lg font-medium tabular-nums"
                >
                  {clock(m.start_date)}
                </time>
                <span className="truncate font-medium">{m.character_name}</span>
                <span className="hidden truncate opacity-80 md:block">
                  {m.prev_corp_ticker && `[${m.prev_corp_ticker}] `}
                  {m.prev_corp_name ?? "—"}
                </span>
                <span className="truncate text-right font-medium md:text-left">
                  {m.corp_ticker ? (
                    <>
                      [{m.corp_ticker}]<span className="hidden md:inline"> {m.corp_name}</span>
                    </>
                  ) : (
                    m.corp_name
                  )}
                </span>
                <span className="hidden text-right opacity-80 md:block">
                  {m.corp_is_npc ? "NPC" : "Player"}
                </span>
              </button>
              {isOpen && (
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 pt-1 pb-4">
                  <EntityImage
                    kind="character"
                    id={m.character_id}
                    size={96}
                    alt={m.character_name ?? ""}
                    className="size-24"
                  />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                    {m.prev_corporation_id && (
                      <>
                        <Link
                          href={`/corporation/${m.prev_corporation_id}`}
                          className="flex min-w-0 items-center gap-2 hover:underline"
                        >
                          <EntityImage
                            kind="corporation"
                            id={m.prev_corporation_id}
                            size={40}
                            className="size-10"
                          />
                          <span className="truncate">{m.prev_corp_name}</span>
                        </Link>
                        <ArrowRightIcon className="size-5 shrink-0" aria-label="to" />
                      </>
                    )}
                    <Link
                      href={`/corporation/${m.corporation_id}`}
                      className="flex min-w-0 items-center gap-2 font-medium hover:underline"
                    >
                      <EntityImage kind="corporation" id={m.corporation_id} size={40} className="size-10" />
                      <span className="truncate">{m.corp_name}</span>
                    </Link>
                    <span className="opacity-80">on {fmtDate(m.start_date)}</span>
                  </div>
                  <Link
                    href={`/character/${m.character_id}`}
                    className="ml-auto flex items-center gap-2 rounded-md bg-primary-foreground px-4 py-2 font-medium text-primary transition-opacity hover:opacity-90"
                  >
                    Open dossier <ArrowRightIcon className="size-4" />
                  </Link>
                </div>
              )}
            </Fresh>
          );
        })}
      </ul>
    </div>
  );
}
