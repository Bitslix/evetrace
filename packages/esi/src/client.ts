import type {
  EsiAffiliation,
  EsiAlliance,
  EsiAllianceHistoryEntry,
  EsiCharacter,
  EsiCorpHistoryEntry,
  EsiCorporation,
  EsiIds,
  EsiKillmailRaw,
  EsiName,
  EsiSkills,
  EsiStatus,
  EsiWar,
} from "./types";

export interface EtagStore {
  get(url: string): string | undefined | Promise<string | undefined>;
  set(url: string, etag: string, expiresAt?: Date): void | Promise<void>;
}

export interface EsiClientOptions {
  userAgent: string;
  baseUrl?: string;
  compatibilityDate?: string;
  timeoutMs?: number;
  etagStore?: EtagStore;
  /** Stop sending requests when the error budget drops below this. */
  errorLimitFloor?: number;
  /**
   * Requests on the wire at once, across every caller of this client (default 20). Keeps bursts
   * small enough that a pause triggered by the rate-limit headers takes effect before the
   * budget is gone.
   */
  maxInFlight?: number;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
}

/**
 * `ok: true` → fresh data. `ok: false` → 304 (unchanged, see `notModified`), 404, or an error.
 * Throttling (420/429) throws EsiThrottledError so the job runner can defer the job.
 */
export type EsiResult<T> =
  | { ok: true; status: 200; data: T; expires?: Date }
  | { ok: false; status: number; notModified: boolean; error?: string; expires?: Date };

export class EsiThrottledError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super(`ESI throttled, retry in ${Math.round(retryAfterMs / 1000)}s`);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * ESI client with the safeguards the old crons improvised (`app.error_count`, `pause420`):
 * - honours X-ESI-Error-Limit-Remain/Reset and pauses before the budget is exhausted
 * - honours 420/429 + Retry-After and the X-Ratelimit-* token bucket headers
 * - sends If-None-Match from an ETag store so unchanged data costs nothing (304)
 */
export class EsiClient {
  private readonly base: string;
  private readonly fetchImpl: typeof fetch;
  private pausedUntil = 0;
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly opts: EsiClientOptions) {
    this.base = (opts.baseUrl ?? "https://esi.evetech.net").replace(/\/$/, "");
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  /** Milliseconds until requests are allowed again (0 = not paused). */
  get pauseRemainingMs(): number {
    return Math.max(0, this.pausedUntil - Date.now());
  }

  /** Route groups as ESI reports them (X-Ratelimit-Group), learned per route template. */
  private readonly groupOfRoute = new Map<string, string>();
  private readonly groupPausedUntil = new Map<string, number>();

  /** "/corporations/123/alliancehistory/" → "/corporations/{id}/alliancehistory/" */
  private static route(path: string): string {
    return path.replace(/\/\d+/g, "/{id}").replace(/\?.*$/, "");
  }

  /** Pause one rate-limit group only; other routes keep going. */
  private pauseGroup(group: string, ms: number, reason: string) {
    const until = Date.now() + ms;
    if (until > (this.groupPausedUntil.get(group) ?? 0)) {
      this.groupPausedUntil.set(group, until);
      this.opts.log?.(`[esi] pausing group ${group} ${Math.round(ms / 1000)}s: ${reason}`);
    }
  }

  private pause(ms: number, reason: string) {
    const until = Date.now() + ms;
    if (until > this.pausedUntil) {
      this.pausedUntil = until;
      this.opts.log?.(`[esi] pausing ${Math.round(ms / 1000)}s: ${reason}`);
    }
  }

  /** Error responses since the last {@link takeErrors}, by "METHOD /route/{id}/ status". */
  private errors = new Map<string, number>();

  /**
   * Error responses (4xx/5xx, which cost ESI's error budget) counted since the last call, then
   * reset: tells which route spends the budget.
   */
  takeErrors(): Map<string, number> {
    const out = this.errors;
    this.errors = new Map();
    return out;
  }

  /** Requests currently on the wire and waiting for a slot. */
  get load(): { active: number; waiting: number } {
    return { active: this.active, waiting: this.waiting.length };
  }

  private async acquire(): Promise<void> {
    if (this.active < (this.opts.maxInFlight ?? 20)) {
      this.active++;
      return;
    }
    // The slot is handed over by release(), so `active` stays counted for us.
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.active--;
  }

  async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
    useEtag = true,
    accessToken?: string,
  ): Promise<EsiResult<T>> {
    await this.acquire();
    try {
      return await this.send<T>(method, path, body, useEtag, accessToken);
    } finally {
      this.release();
    }
  }

  private async send<T>(
    method: "GET" | "POST",
    path: string,
    body: unknown,
    useEtag: boolean,
    accessToken?: string,
  ): Promise<EsiResult<T>> {
    const route = EsiClient.route(path);
    const group = this.groupOfRoute.get(route);
    const wait = Math.max(
      this.pauseRemainingMs,
      group ? (this.groupPausedUntil.get(group) ?? 0) - Date.now() : 0,
    );
    if (wait > 0) await sleep(wait);

    const url = `${this.base}${path}`;
    const headers: Record<string, string> = {
      "User-Agent": this.opts.userAgent,
      Accept: "application/json",
      "X-Compatibility-Date": this.opts.compatibilityDate ?? "2025-08-26",
    };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    // Authenticated answers are per pilot and short-lived: no ETag store for them.
    const etagKey = method === "GET" && useEtag && !accessToken ? url : undefined;
    if (etagKey && this.opts.etagStore) {
      const etag = await this.opts.etagStore.get(etagKey);
      if (etag) headers["If-None-Match"] = etag;
    }

    // Transport errors (ECONNRESET, timeouts) are retried a few times; they don't count
    // against ESI's error budget because no HTTP response was produced.
    let res: Response | undefined;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3 && !res; attempt++) {
      try {
        res = await this.fetchImpl(url, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(this.opts.timeoutMs ?? 15_000),
        });
      } catch (err) {
        lastErr = err;
        await sleep(400 * 2 ** attempt);
      }
    }
    if (!res) {
      const cause = (lastErr as { cause?: { code?: string } })?.cause?.code;
      return {
        ok: false,
        status: 0,
        notModified: false,
        error: cause ?? (lastErr instanceof Error ? lastErr.message : String(lastErr)),
      };
    }

    this.inspectLimits(res, route);
    if (res.status >= 400) {
      const key = `${method} ${route} ${res.status}`;
      this.errors.set(key, (this.errors.get(key) ?? 0) + 1);
    }
    const expiresHeader = res.headers.get("expires");
    const expires = expiresHeader ? new Date(expiresHeader) : undefined;

    if (res.status === 304) return { ok: false, status: 304, notModified: true, expires };
    if (res.status === 404) return { ok: false, status: 404, notModified: false };
    if (res.status === 420 || res.status === 429) {
      const retry = Number(res.headers.get("retry-after") ?? 60) * 1000;
      // 429 = one route group's token bucket is empty; 420 = the global error budget.
      const limited = res.status === 429 ? this.groupOfRoute.get(route) : undefined;
      if (limited) this.pauseGroup(limited, retry, "HTTP 429");
      else this.pause(retry, `HTTP ${res.status}`);
      throw new EsiThrottledError(retry);
    }
    if (!res.ok) {
      const error = (await res.text().catch(() => "")).slice(0, 500);
      return { ok: false, status: res.status, notModified: false, error };
    }

    const data = (await res.json()) as T;
    const etag = res.headers.get("etag");
    if (etagKey && etag && this.opts.etagStore) await this.opts.etagStore.set(etagKey, etag, expires);
    return { ok: true, status: 200, data, expires };
  }

  private inspectLimits(res: Response, route: string) {
    const group = res.headers.get("x-ratelimit-group");
    if (group) this.groupOfRoute.set(route, group);
    const remain = res.headers.get("x-esi-error-limit-remain");
    const reset = res.headers.get("x-esi-error-limit-reset");
    if (remain !== null && Number(remain) < (this.opts.errorLimitFloor ?? 20)) {
      this.pause((Number(reset ?? 60) + 1) * 1000, `error limit low (${remain})`);
    }
    const tokens = res.headers.get("x-ratelimit-remaining");
    if (tokens !== null && Number(tokens) < 5) {
      if (group) this.pauseGroup(group, 5_000, `bucket low (${tokens} left)`);
      else this.pause(5_000, `rate-limit bucket low (${tokens})`);
    }
  }

  // --- endpoints -------------------------------------------------------------------------------

  status() {
    return this.request<EsiStatus>("GET", "/status/", undefined, false);
  }

  /** `useEtag = false` asks for the full answer even when an ETag is stored (no 304). */
  character(id: number, useEtag = true) {
    return this.request<EsiCharacter>("GET", `/characters/${id}/`, undefined, useEtag);
  }

  /** Needs an SSO access token of that character with scope esi-skills.read_skills.v1. */
  characterSkills(id: number, accessToken: string) {
    return this.request<EsiSkills>("GET", `/characters/${id}/skills/`, undefined, false, accessToken);
  }

  characterCorpHistory(id: number) {
    return this.request<EsiCorpHistoryEntry[]>("GET", `/characters/${id}/corporationhistory/`);
  }

  /** Up to 1000 ids per call. */
  affiliation(ids: number[]) {
    return this.request<EsiAffiliation[]>("POST", "/characters/affiliation/", ids);
  }

  /** `useEtag = false` asks for the full answer even when an ETag is stored (no 304). */
  corporation(id: number, useEtag = true) {
    return this.request<EsiCorporation>("GET", `/corporations/${id}/`, undefined, useEtag);
  }

  corporationAllianceHistory(id: number) {
    return this.request<EsiAllianceHistoryEntry[]>("GET", `/corporations/${id}/alliancehistory/`);
  }

  alliances() {
    return this.request<number[]>("GET", "/alliances/");
  }

  /** `useEtag = false` asks for the full answer even when an ETag is stored (no 304). */
  alliance(id: number, useEtag = true) {
    return this.request<EsiAlliance>("GET", `/alliances/${id}/`, undefined, useEtag);
  }

  allianceCorporations(id: number) {
    return this.request<number[]>("GET", `/alliances/${id}/corporations/`);
  }

  /** Killmails are immutable – no ETag needed. */
  killmail(id: number, hash: string) {
    return this.request<EsiKillmailRaw>("GET", `/killmails/${id}/${hash}/`, undefined, false);
  }

  /** Newest war ids first, 2000 per call; `maxWarId` pages back to older wars. */
  warIds(maxWarId?: number) {
    return this.request<number[]>(
      "GET",
      maxWarId ? `/wars/?max_war_id=${maxWarId}` : "/wars/",
      undefined,
      false,
    );
  }

  /** One war. Finished wars never change, so the ETag is only worth keeping for running ones. */
  war(id: number, useEtag = false) {
    return this.request<EsiWar>("GET", `/wars/${id}/`, undefined, useEtag);
  }

  /** Exact-name lookup, up to 500 names per call; unknown names are simply missing. */
  ids(names: string[]) {
    return this.request<EsiIds>("POST", "/universe/ids/", names, false);
  }

  /** Up to 1000 ids per call. */
  names(ids: number[]) {
    return this.request<EsiName[]>("POST", "/universe/names/", ids);
  }
}
