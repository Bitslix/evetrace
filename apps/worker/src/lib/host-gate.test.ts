import { describe, expect, it, vi } from "vitest";
import { configureHost, HostThrottledError, hostPauseMs, politeFetch } from "./host-gate";

const ok = () => new Response("{}", { status: 200 });

describe("politeFetch", () => {
  it("spaces parallel requests to one host by its minimum interval", async () => {
    configureHost("pace.test", 60);
    const starts: number[] = [];
    const fetchImpl = vi.fn(async () => {
      starts.push(Date.now());
      return ok();
    }) as unknown as typeof fetch;
    await Promise.all([1, 2, 3].map((i) => politeFetch(`https://pace.test/${i}`, {}, fetchImpl)));
    expect(starts).toHaveLength(3);
    for (let i = 1; i < starts.length; i++)
      expect((starts[i] ?? 0) - (starts[i - 1] ?? 0)).toBeGreaterThanOrEqual(55);
  });

  it("stops asking a host after 429 until Retry-After has passed", async () => {
    configureHost("busy.test", 0);
    const fetchImpl = vi.fn(
      async () => new Response("", { status: 429, headers: { "retry-after": "30" } }),
    ) as unknown as typeof fetch;
    await expect(politeFetch("https://busy.test/a", {}, fetchImpl)).rejects.toBeInstanceOf(
      HostThrottledError,
    );
    expect(hostPauseMs("busy.test")).toBeGreaterThan(25_000);
    // The next call is refused without touching the network.
    await expect(politeFetch("https://busy.test/b", {}, fetchImpl)).rejects.toBeInstanceOf(
      HostThrottledError,
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("treats 403 as a one-hour ban only where the host says so", async () => {
    configureHost("ban.test", 0, true);
    configureHost("plain.test", 0, false);
    const forbidden = vi.fn(async () => new Response("", { status: 403 })) as unknown as typeof fetch;
    await expect(politeFetch("https://ban.test/x", {}, forbidden)).rejects.toBeInstanceOf(HostThrottledError);
    expect(hostPauseMs("ban.test")).toBeGreaterThan(59 * 60_000);
    const res = await politeFetch("https://plain.test/x", {}, forbidden);
    expect(res.status).toBe(403);
    expect(hostPauseMs("plain.test")).toBe(0);
  });

  it("backs off longer each time a host keeps throttling, and resets on a normal answer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      configureHost("slow.test", 0, false, { baseMs: 120_000, maxMs: 1_800_000 });
      let status = 429;
      const fetchImpl = vi.fn(
        async () => new Response("", { status, headers: { "retry-after": "5" } }),
      ) as unknown as typeof fetch;
      const pauses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const err = await politeFetch("https://slow.test/x", {}, fetchImpl).catch((e) => e);
        expect(err).toBeInstanceOf(HostThrottledError);
        pauses.push((err as HostThrottledError).retryAfterMs);
        vi.setSystemTime(Date.now() + hostPauseMs("slow.test") + 1); // sit the pause out
      }
      expect(pauses).toEqual([120_000, 240_000, 480_000, 960_000, 1_800_000, 1_800_000]);

      status = 200;
      expect((await politeFetch("https://slow.test/x", {}, fetchImpl)).status).toBe(200);
      status = 429;
      await expect(politeFetch("https://slow.test/x", {}, fetchImpl)).rejects.toMatchObject({
        retryAfterMs: 120_000,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
