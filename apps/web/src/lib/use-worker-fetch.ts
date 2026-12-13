"use client";

import { useEffect, useState } from "react";

/** Fetched results, kept a few minutes so switching tabs back and forth does not ask again. */
const KEEP_MS = 5 * 60_000;
const fetched = new Map<string, { at: number; json: unknown }>();

/** While the worker computes: ask again this often, for at most this long. */
const POLL_MS = 3_000;
const POLL_FOR_MS = 3 * 60_000;

export interface WorkerFetch<T> {
  /** The ready response. */
  result: T | null;
  /** The server answered `{ status: "pending" }`: the worker is on it, asking again. */
  pending: boolean;
  error: string | null;
  retry(): void;
}

/**
 * Fetches a JSON result computed by the worker when a tab opens (its panel mounts only then).
 * Until the worker is done the server answers `{ status: "pending" }` (202) and this asks again
 * every few seconds; any other answer is the result.
 */
export function useWorkerFetch<T>(
  url: string,
  /** A ready answer that is not complete yet (names still loading): shown, and asked for again. */
  incomplete?: (result: T) => boolean,
): WorkerFetch<T> {
  const [result, setResult] = useState<T | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt re-runs the fetch on Retry; `incomplete` is only read on an answer.
  useEffect(() => {
    const hit = fetched.get(url);
    if (hit && Date.now() - hit.at < KEEP_MS) {
      setResult(hit.json as T);
      return;
    }
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    setError(null);
    const ask = async () => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as { status?: string };
        if (!live) return;
        if (json.status !== "pending") {
          setPending(false);
          setResult(json as T);
          // Kept for tab switches only once complete; until then ask again a little slower.
          if (!incomplete?.(json as T)) fetched.set(url, { at: Date.now(), json });
          else if (Date.now() - started < POLL_FOR_MS) timer = setTimeout(ask, POLL_MS * 2);
        } else if (Date.now() - started < POLL_FOR_MS) {
          setPending(true);
          timer = setTimeout(ask, POLL_MS);
        } else {
          setPending(false);
          setError("still being computed, try again in a few minutes");
        }
      } catch (e) {
        if (live) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [url, attempt]);

  return { result, pending, error, retry: () => setAttempt((a) => a + 1) };
}
