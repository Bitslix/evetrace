"use client";

import { ArrowUpRightIcon, ChartCandlestickIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

const HREF = "https://eveterminal.app";
/** Folds itself away after this long; the clock pauses while the pointer or focus is on it. */
const SHOW_MS = 8000;

/**
 * One quiet line above the header for our sister project, EVE Market Terminal. Shown on every page
 * load, folded away after 8 s or with the ×. Nothing is stored: the state lives in the root layout,
 * which stays mounted across page changes, so a folded banner stays gone while you browse and comes
 * back only on a full reload. On phones it is a plain muted line, so it never reads as the header.
 */
export function TerminalPromo() {
  const [state, setState] = useState<"shown" | "folding" | "gone">("shown");
  const left = useRef(SHOW_MS);
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const fold = () => {
    clearTimeout(timer.current);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setState((s) => (s === "shown" ? (still ? "gone" : "folding") : s));
  };

  const resume = () => {
    clearTimeout(timer.current);
    started.current = Date.now();
    timer.current = setTimeout(fold, left.current);
  };
  const pause = () => {
    clearTimeout(timer.current);
    left.current = Math.max(1500, left.current - (Date.now() - started.current));
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: start the clock once, on mount
  useEffect(() => {
    resume();
    return () => clearTimeout(timer.current);
  }, []);

  if (state === "gone") return null;
  const folding = state === "folding";

  return (
    <aside
      aria-label="EVE Market Terminal"
      data-ui="terminal-promo"
      onPointerEnter={folding ? undefined : pause}
      onPointerLeave={folding ? undefined : resume}
      onFocus={folding ? undefined : pause}
      onBlur={folding ? undefined : resume}
      onTransitionEnd={(e) => {
        if (folding && e.target === e.currentTarget) setState("gone");
      }}
      className={`grid text-xs text-muted-foreground transition-[grid-template-rows,opacity] duration-500 ease-out sm:bg-card sm:text-[0.8125rem] ${
        folding ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]"
      }`}
    >
      <div className="overflow-hidden">
        <div className="page flex h-7 items-center justify-center gap-2 sm:h-8 sm:justify-start">
          <a
            href={HREF}
            target="_blank"
            rel="noopener"
            className="group flex min-w-0 items-center gap-1.5 transition-colors hover:text-foreground sm:flex-1 sm:gap-2"
          >
            {/* Phones: one muted sentence, no icon, nothing that looks like a site name. */}
            <span className="truncate sm:hidden">
              Also from us: <span className="text-primary">EVE Market Terminal</span>
            </span>
            <ArrowUpRightIcon aria-hidden className="size-3 shrink-0 text-primary sm:hidden" />

            <ChartCandlestickIcon aria-hidden className="hidden size-3.5 shrink-0 text-primary sm:block" />
            <span className="hidden shrink-0 font-medium text-foreground sm:inline">EVE Market Terminal</span>
            <span aria-hidden className="hidden shrink-0 opacity-40 sm:inline">
              ·
            </span>
            <span className="hidden truncate sm:inline">
              New from us: candles, order books and market pulse for Jita, Amarr, Dodixie, Rens and Hek
            </span>
            <span className="ml-auto hidden shrink-0 items-center gap-0.5 text-primary/90 group-hover:text-primary sm:inline-flex">
              eveterminal.app
              <ArrowUpRightIcon aria-hidden className="size-3" />
            </span>
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          <button
            type="button"
            onClick={fold}
            aria-label="Hide EVE Market Terminal banner"
            title="Hide"
            className="grid size-6 shrink-0 place-items-center rounded-sm opacity-50 transition hover:bg-accent hover:opacity-100 sm:-mr-1 sm:opacity-60"
          >
            <XIcon className="size-3 sm:size-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
