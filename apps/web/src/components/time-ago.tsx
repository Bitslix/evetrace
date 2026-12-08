"use client";

import { useEffect, useState } from "react";
import { fmtDate, fmtDateTime, fmtRelative } from "@/lib/format";

/**
 * Relative time ("3 hours ago"), computed in the browser so server output stays prerenderable.
 * Before hydration the absolute date is shown.
 */
export function TimeAgo({ ts, className }: { ts: number | null | undefined; className?: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now() / 1000);
    const t = setInterval(() => setNow(Date.now() / 1000), 60_000);
    return () => clearInterval(t);
  }, []);
  if (!ts) return <span className={className}>–</span>;
  return (
    <time dateTime={new Date(ts * 1000).toISOString()} title={fmtDateTime(ts)} className={className}>
      {now === null ? fmtDate(ts) : fmtRelative(ts, now)}
    </time>
  );
}
