import type { JobContext } from "../context";
import { kvGet } from "./kv";

interface Status {
  online: boolean;
  checkedAt: string;
}

/**
 * Should ESI-heavy sweeps run right now? No while the client is paused (error limit / 420 / 429)
 * or while the last status check (≤ 10 min old) says Tranquility is offline (daily downtime).
 * Replaces util/isDowntime.js, which compared clock strings and missed part of the window.
 */
export function esiReady(ctx: JobContext): boolean {
  if (ctx.esi.pauseRemainingMs > 0) return false;
  const s = kvGet<Status>(ctx.db, "esi:status");
  if (!s) return true;
  const fresh = Date.now() - new Date(s.checkedAt).getTime() < 10 * 60_000;
  return !fresh || s.online;
}
