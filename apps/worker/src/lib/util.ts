export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Unix seconds (the unit drizzle's `mode: "timestamp"` columns store). */
export const nowSec = () => Math.floor(Date.now() / 1000);

export const toSec = (d: Date | string) => Math.floor(new Date(d).getTime() / 1000);

export function chunk<T>(arr: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Map with bounded concurrency; collects results in input order. Rejections propagate. */
export async function pMap<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T, i);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Like pMap but never rejects; failures are passed to onError. */
export async function pEach<T>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
  onError: (item: T, err: unknown) => void,
): Promise<void> {
  await pMap(items, concurrency, async (item) => {
    try {
      await fn(item);
    } catch (err) {
      onError(item, err);
    }
  });
}

export function utcDay(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}
