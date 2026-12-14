import { HostThrottledError, politeFetch } from "../lib/host-gate";
import { sleep } from "../lib/util";
import type { EsiKillmail, ZkbMeta } from "./killmails";

const R2Z2 = "https://r2z2.zkillboard.com/ephemeral";
const ZKB_API = "https://zkillboard.com/api";

const headers = () => ({
  "User-Agent": process.env.USER_AGENT ?? "evetrace",
  Accept: "application/json",
  "Accept-Encoding": "gzip",
});

export interface R2Z2Package {
  killmail_id: number;
  hash: string;
  esi: EsiKillmail;
  zkb: ZkbMeta & { attackerCount?: number };
  sequence_id: number;
  uploaded_at?: number;
}

/**
 * Paced fetch (see host-gate) with a few retries on transport errors (ECONNRESET, timeouts) –
 * not on HTTP errors. Rate-limit answers surface as HostThrottledError, never retried here.
 */
export async function fetchRetry(url: string, timeoutMs = 15_000, tries = 4): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await politeFetch(url, { headers: headers(), signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      if (e instanceof HostThrottledError) throw e;
      last = e;
      await sleep(500 * 2 ** i);
    }
  }
  const cause = (last as { cause?: { code?: string } })?.cause?.code;
  throw new Error(`${url}: ${cause ?? (last instanceof Error ? last.message : String(last))}`);
}

export async function r2z2Head(): Promise<number> {
  const res = await fetchRetry(`${R2Z2}/sequence.json`);
  if (!res.ok) throw new Error(`R2Z2 sequence: HTTP ${res.status}`);
  const body = (await res.json()) as { sequence?: number };
  if (!body.sequence) throw new Error("R2Z2 sequence: empty response");
  return body.sequence;
}

/** null = not (yet) available at this sequence. */
export async function r2z2Fetch(seq: number): Promise<R2Z2Package | null> {
  const res = await fetchRetry(`${R2Z2}/${seq}.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`R2Z2 ${seq}: HTTP ${res.status}`);
  const body = (await res.json()) as Partial<R2Z2Package>;
  return body.esi && body.zkb ? (body as R2Z2Package) : null;
}

/**
 * zKillboard's API now inlines the full ESI killmail (victim, attackers, time, system) next to
 * `zkb`; older responses only carried id + hash. Both shapes are handled by the seed.
 */
export type ZkbListEntry = { killmail_id: number; zkb: ZkbMeta } & Partial<
  Pick<EsiKillmail, "killmail_time" | "solar_system_id" | "victim" | "attackers" | "war_id">
>;

export function inlineKillmail(e: ZkbListEntry): EsiKillmail | null {
  if (!e.victim || !e.attackers || !e.killmail_time || !e.solar_system_id) return null;
  return {
    killmail_id: e.killmail_id,
    killmail_time: e.killmail_time,
    solar_system_id: e.solar_system_id,
    victim: e.victim,
    attackers: e.attackers,
    war_id: e.war_id,
  };
}

/**
 * zKillboard API: recent killmails of an entity (used by the dev seed to discover members of a
 * corp/alliance – ESI has no public member list). Max 1 request/second.
 */
export async function zkbList(
  kind: "characterID" | "corporationID" | "allianceID",
  id: number,
  page = 1,
): Promise<ZkbListEntry[]> {
  const res = await fetchRetry(`${ZKB_API}/${kind}/${id}/page/${page}/`, 30_000);
  if (!res.ok) throw new Error(`zKillboard ${kind}/${id}: HTTP ${res.status}`);
  return (await res.json()) as ZkbListEntry[];
}

/**
 * zKillboard's lifetime statistics of an entity (totals, ranks, months, ship groups, labels).
 * The URL redirects once (Cloudflare); fetch follows it. null when zKillboard answers with an
 * error object ("Invalid type or id").
 */
export async function zkbStats(
  kind: "characterID" | "corporationID" | "allianceID",
  id: number,
): Promise<Record<string, unknown> | null> {
  const res = await fetchRetry(`${ZKB_API}/stats/${kind}/${id}/`, 30_000);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`zKillboard stats ${kind}/${id}: HTTP ${res.status}`);
  const body = (await res.json()) as Record<string, unknown> | null;
  return body && typeof body === "object" && !("error" in body) ? body : null;
}
