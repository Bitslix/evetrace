import { describe, expect, it, vi } from "vitest";
import { EsiClient, EsiThrottledError } from "./client";

function mockFetch(responses: Array<{ status: number; body?: unknown; headers?: Record<string, string> }>) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift() ?? { status: 500 };
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: r.headers,
    });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

describe("EsiClient", () => {
  it("returns data and stores the ETag, then sends If-None-Match and reports 304", async () => {
    const store = new Map<string, string>();
    const { fn, calls } = mockFetch([
      { status: 200, body: [1, 2, 3], headers: { etag: '"abc"' } },
      { status: 304 },
    ]);
    const esi = new EsiClient({
      userAgent: "test",
      fetchImpl: fn,
      etagStore: { get: (u) => store.get(u), set: (u, e) => void store.set(u, e) },
    });

    const first = await esi.alliances();
    expect(first.ok && first.data).toEqual([1, 2, 3]);
    expect(store.size).toBe(1);

    const second = await esi.alliances();
    expect(second.ok).toBe(false);
    expect(!second.ok && second.notModified).toBe(true);
    const sent = (i: number) => (calls[i]?.init.headers ?? {}) as Record<string, string>;
    expect(sent(1)["If-None-Match"]).toBe('"abc"');
    expect(sent(0)["User-Agent"]).toBe("test");
  });

  it("throws EsiThrottledError on 420 and pauses further requests", async () => {
    const { fn } = mockFetch([{ status: 420, headers: { "retry-after": "30" } }]);
    const esi = new EsiClient({ userAgent: "t", fetchImpl: fn });
    await expect(esi.status()).rejects.toBeInstanceOf(EsiThrottledError);
    expect(esi.pauseRemainingMs).toBeGreaterThan(25_000);
  });

  it("pauses when the error budget runs low", async () => {
    const { fn } = mockFetch([
      {
        status: 200,
        body: {},
        headers: { "x-esi-error-limit-remain": "5", "x-esi-error-limit-reset": "20" },
      },
    ]);
    const esi = new EsiClient({ userAgent: "t", fetchImpl: fn });
    await esi.status();
    expect(esi.pauseRemainingMs).toBeGreaterThan(15_000);
  });

  it("maps 404 to a non-ok result instead of throwing", async () => {
    const { fn } = mockFetch([{ status: 404, body: { error: "not found" } }]);
    const esi = new EsiClient({ userAgent: "t", fetchImpl: fn });
    const r = await esi.character(1);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(404);
  });

  it("counts error responses per route until they are taken", async () => {
    const { fn } = mockFetch([
      { status: 404, body: {} },
      { status: 404, body: {} },
      { status: 200, body: {} },
    ]);
    const esi = new EsiClient({ userAgent: "t", fetchImpl: fn });
    await esi.character(1);
    await esi.character(2);
    await esi.status();
    expect([...esi.takeErrors()]).toEqual([["GET /characters/{id}/ 404", 2]]);
    expect(esi.takeErrors().size).toBe(0);
  });

  it("keeps at most maxInFlight requests on the wire", async () => {
    let live = 0;
    let peak = 0;
    const fetchImpl = (async () => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 20));
      live--;
      return new Response("[]", { status: 200 });
    }) as unknown as typeof fetch;
    const esi = new EsiClient({ userAgent: "test", fetchImpl, maxInFlight: 2 });
    const results = await Promise.all(Array.from({ length: 7 }, () => esi.alliances()));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(peak).toBe(2);
    expect(esi.load).toEqual({ active: 0, waiting: 0 });
  });

  it("pauses only the route group whose bucket runs low", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      seen.push(url);
      const low = url.includes("/alliances/");
      return new Response("[]", {
        status: 200,
        headers: low
          ? { "x-ratelimit-group": "alliance", "x-ratelimit-remaining": "2" }
          : { "x-ratelimit-group": "status", "x-ratelimit-remaining": "100" },
      });
    }) as unknown as typeof fetch;
    const esi = new EsiClient({ userAgent: "test", fetchImpl });
    await esi.alliances(); // learns the group and finds it low
    const t = Date.now();
    await esi.status(); // another group: not held back
    expect(Date.now() - t).toBeLessThan(1000);
    expect(esi.pauseRemainingMs).toBe(0);
  });
});
