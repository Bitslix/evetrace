import { sleep } from "./util";

/**
 * Per-host request pacing for everything that is not ESI (the ESI client has its own limits).
 * Every request to a host reserves the next free start time, so callers running in parallel
 * still leave the host's minimum gap between requests. When a host says "too many" (429/420/503
 * with Retry-After) or blocks us (403 on zKillboard: a one-hour ban), the whole process stops
 * asking that host until the pause is over.
 *
 * Limits, from the hosts' own documentation:
 * - r2z2.zkillboard.com: at most 15 requests/s per IP, violators are banned for an hour.
 *   We stay at 10/s, the pace zKillboard's own example uses.
 * - zkillboard.com/api: no number given; "avoid request bursts". We keep 1 request per 1.1 s.
 * - forums.eveonline.com (Discourse): one page every 1.5 s.
 *
 * Hosts configured with a backoff pause longer each time they throttle us in a row (2 min, 4, 8 …
 * up to 30 min for zKillboard), so a host that keeps refusing is not asked again every minute.
 * Any answer that is not a throttle resets the count. A ban (403) always pauses at least an hour.
 */

export class HostThrottledError extends Error {
  constructor(
    public readonly host: string,
    public readonly retryAfterMs: number,
  ) {
    super(`${host} throttled, retry in ${Math.round(retryAfterMs / 1000)}s`);
  }
}

export interface Backoff {
  /** Pause after the first throttle in a row; doubles with each further one. */
  baseMs: number;
  maxMs: number;
}

interface Gate {
  minIntervalMs: number;
  /** A 403 from this host means a ban rather than a missing page. */
  banOn403: boolean;
  backoff: Backoff | undefined;
  /** Throttle answers in a row (reset by any other answer). */
  strikes: number;
  /** When the last request actually went out. */
  last: number;
  pausedUntil: number;
  /** Callers line up here: each one waits for the previous to start. */
  tail: Promise<void>;
  queued: number;
}

const newGate = (minIntervalMs: number, banOn403: boolean, backoff?: Backoff): Gate => ({
  minIntervalMs,
  banOn403,
  backoff,
  strikes: 0,
  last: 0,
  pausedUntil: 0,
  tail: Promise.resolve(),
  queued: 0,
});

const gates = new Map<string, Gate>();

export function configureHost(
  host: string,
  minIntervalMs: number,
  banOn403 = false,
  backoff?: Backoff,
): void {
  gates.set(host, newGate(minIntervalMs, banOn403, backoff));
}

const ZKB_BACKOFF: Backoff = { baseMs: 2 * 60_000, maxMs: 30 * 60_000 };
configureHost("r2z2.zkillboard.com", 100, true, ZKB_BACKOFF);
configureHost("zkillboard.com", 1100, true, ZKB_BACKOFF);
configureHost("forums.eveonline.com", 1500);
configureHost("ref-data.everef.net", 1000);

/** Hosts we know nothing about still get a gentle default. */
const DEFAULT_INTERVAL_MS = 1000;
/** Waits longer than this are not slept through: the job is put back instead. */
const MAX_INLINE_WAIT_MS = 10_000;
const BAN_PAUSE_MS = 60 * 60_000;
const DEFAULT_RETRY_MS = 60_000;

function gateFor(host: string): Gate {
  let g = gates.get(host);
  if (!g) {
    g = newGate(DEFAULT_INTERVAL_MS, false);
    gates.set(host, g);
  }
  return g;
}

/** Milliseconds until the host may be asked again (0 = now). */
export function hostPauseMs(host: string): number {
  return Math.max(0, gateFor(host).pausedUntil - Date.now());
}

function pauseHost(g: Gate, host: string, askedMs: number): never {
  g.strikes++;
  const ms = g.backoff
    ? Math.max(askedMs, Math.min(g.backoff.maxMs, g.backoff.baseMs * 2 ** (g.strikes - 1)))
    : askedMs;
  g.pausedUntil = Math.max(g.pausedUntil, Date.now() + ms);
  throw new HostThrottledError(host, ms);
}

function retryAfterMs(res: Response): number {
  const header = res.headers.get("retry-after");
  if (!header) return DEFAULT_RETRY_MS;
  const secs = Number(header);
  if (Number.isFinite(secs)) return Math.max(1000, secs * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(1000, at - Date.now()) : DEFAULT_RETRY_MS;
}

/** fetch() that keeps the host's pace and stops on rate-limit answers (throws HostThrottledError). */
export async function politeFetch(
  url: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const host = new URL(url).hostname;
  const g = gateFor(host);
  const pause = g.pausedUntil - Date.now();
  if (pause > MAX_INLINE_WAIT_MS) throw new HostThrottledError(host, pause);
  // A queue this long would not start within the wait limit: put the job back instead.
  if ((g.queued + 1) * g.minIntervalMs > MAX_INLINE_WAIT_MS)
    throw new HostThrottledError(host, (g.queued + 1) * g.minIntervalMs);

  // Line up behind the previous caller; the gap is measured from its actual start.
  const ahead = g.tail;
  let started!: () => void;
  g.tail = new Promise<void>((r) => {
    started = r;
  });
  g.queued++;
  try {
    await ahead;
    const start = Math.max(g.last + g.minIntervalMs, g.pausedUntil);
    if (start - Date.now() > MAX_INLINE_WAIT_MS) throw new HostThrottledError(host, start - Date.now());
    // Timers may fire a few ms early (libuv caches its clock): sleep until the slot really starts.
    while (Date.now() < start) await sleep(start - Date.now());
    g.last = Date.now();
  } finally {
    g.queued--;
    started();
  }

  const res = await fetchImpl(url, init);
  if (res.status === 429 || res.status === 420 || res.status === 503) {
    await res.body?.cancel().catch(() => {});
    pauseHost(g, host, retryAfterMs(res));
  }
  if (res.status === 403 && g.banOn403) {
    await res.body?.cancel().catch(() => {});
    pauseHost(g, host, BAN_PAUSE_MS);
  }
  g.strikes = 0;
  return res;
}
