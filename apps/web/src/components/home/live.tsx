"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";

/** How often a visible page pulls the board again. Data itself is cached for 30 s on the server. */
const INTERVAL = 30_000;

/**
 * Set once the page has refreshed itself in the background. Anything that mounts after that came
 * with new data, so {@link Fresh} can mark it; on the first load nothing is "new".
 */
let refreshed = false;

/**
 * Keeps the server-rendered page current while it stays open: re-fetches the route every 30 s
 * while the tab is visible (and at once when it becomes visible again after a while), and shows a
 * small live mark with the age of the data. React merges the new payload into the page, so open
 * rows, scroll position and the running ticker stay as they are.
 */
export function LiveRefresh() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [at, setAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const last = useRef(at);

  useEffect(() => {
    const pull = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      last.current = Date.now();
      refreshed = true;
      startTransition(() => router.refresh());
      setAt(last.current);
    };
    const tick = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - last.current >= INTERVAL) pull();
    }, 5_000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last.current >= INTERVAL) pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  const age = Math.max(0, Math.round((now - at) / 1000));
  return (
    <span
      data-ui="live"
      title={`Updated ${age < 5 ? "just now" : `${age} s ago`} · refreshes every 30 seconds while open`}
      className="flex shrink-0 items-center gap-2 text-sm font-medium tracking-wide uppercase"
    >
      <span aria-hidden className="relative flex size-2.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-[var(--sec-08)] opacity-60 motion-reduce:animate-none" />
        <span className="relative inline-flex size-2.5 rounded-full bg-[var(--sec-08)]" />
      </span>
      Live
    </span>
  );
}

/** Marks children that arrived with a background refresh (a new ticker item, a new board row). */
export function Fresh({
  as: Tag = "span",
  className = "",
  freshClassName = "fresh",
  children,
}: {
  as?: "span" | "li";
  className?: string;
  /** Classes the element carries when it arrived with a refresh. */
  freshClassName?: string;
  children: ReactNode;
}) {
  const [isNew] = useState(() => refreshed);
  return (
    <Tag data-fresh={isNew || undefined} className={`${className} ${isNew ? freshClassName : ""}`}>
      {children}
    </Tag>
  );
}

/** A figure that flashes briefly when a refresh changes it. */
export function LiveValue({ value }: { value: string }) {
  const prev = useRef(value);
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (prev.current !== value) {
      prev.current = value;
      setFlash((n) => n + 1);
    }
  }, [value]);
  // Re-keying restarts the animation on every change.
  return (
    <span key={flash} className={flash ? "changed inline-block" : undefined}>
      {value}
    </span>
  );
}
