"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Re-render the server components every few seconds (used while the worker fetches an entity). */
export function AutoRefresh({
  intervalMs = 4000,
  maxTries = 30,
}: {
  intervalMs?: number;
  maxTries?: number;
}) {
  const router = useRouter();
  useEffect(() => {
    let tries = 0;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (++tries > maxTries) return clearInterval(t);
      router.refresh();
    }, intervalMs);
    return () => clearInterval(t);
  }, [router, intervalMs, maxTries]);
  return null;
}
