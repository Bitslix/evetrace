"use client";

import { useEffect, useRef } from "react";

/**
 * Endless scroll: calls `load` once the returned element (placed after the last row) comes within
 * `margin` of the viewport. The observer is re-armed whenever `enabled` or `resetKey` changes, so a
 * page that still leaves the end in view loads the next one straight away.
 */
export function useEndlessScroll<T extends Element = HTMLDivElement>(
  load: () => void,
  enabled: boolean,
  resetKey?: unknown,
  margin = "800px",
) {
  const ref = useRef<T>(null);
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey only re-arms the observer.
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) latest.current();
      },
      { rootMargin: `${margin} 0px` },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [enabled, resetKey, margin]);
  return ref;
}
