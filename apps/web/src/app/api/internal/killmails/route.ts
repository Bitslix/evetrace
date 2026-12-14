import { createHash, timingSafeEqual } from "node:crypto";
import { connection, type NextRequest } from "next/server";
import { all, get } from "@/lib/data/db";

const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 1000;
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

const error = (status: number, message: string, extra: Record<string, string> = {}) =>
  Response.json({ error: message }, { status, headers: { ...HEADERS, ...extra } });

/** Constant-time compare; hashing first hides the token's length as well. */
function authorized(header: string | null, token: string): boolean {
  const match = header?.match(/^Bearer\s+(.+)$/i);
  if (!match?.[1]) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(match[1].trim()), digest(token));
}

/** Non-negative integer query parameter; `fallback` when absent, null when malformed. */
function intParam(value: string | null, fallback: number): number | null {
  if (value === null || value === "") return fallback;
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : null;
}

/**
 * GET /api/internal/killmails?after=<seq>&limit=<n>: the raw zKillboard R2Z2 packages the worker
 * read (table `killmail_feed`, kept for KILLMAIL_FEED_RETENTION_HOURS), for sister services on the
 * same IP so that only EVETrace polls R2Z2. Bearer INTERNAL_API_TOKEN; without it set: 404.
 *
 * `{ packages: [...], next, head, oldest }`: packages with seq > after in order (at most `limit`,
 * default 500, max 1000), `next` = seq of the last one (or `after` when none), `head`/`oldest` =
 * newest/oldest seq still kept (null when empty). Resume with `after=next`; when `after` is below
 * `oldest - 1`, packages in between were pruned.
 */
export async function GET(req: NextRequest) {
  await connection(); // per request, never prerendered or cached
  const token = process.env.INTERNAL_API_TOKEN?.trim();
  if (!token) return error(404, "not found");
  if (!authorized(req.headers.get("authorization"), token))
    return error(401, "unauthorized", { "WWW-Authenticate": "Bearer" });

  const params = req.nextUrl.searchParams;
  const after = intParam(params.get("after"), 0);
  const limit = intParam(params.get("limit"), DEFAULT_LIMIT);
  if (after === null || limit === null || limit < 1)
    return error(400, "after and limit must be non-negative integers, limit at least 1");

  const rows = all<{ seq: number; package: string }>(
    `select seq, package from killmail_feed where seq > ? order by seq limit ?`,
    after,
    Math.min(limit, MAX_LIMIT),
  );
  const bounds = get<{ head: number | null; oldest: number | null }>(
    `select max(seq) head, min(seq) oldest from killmail_feed`,
  );
  const next = rows.at(-1)?.seq ?? after;
  // The packages are stored as JSON already: splice them in instead of parsing them again.
  const body = `{"packages":[${rows.map((r) => r.package).join(",")}],"next":${next},"head":${JSON.stringify(
    bounds?.head ?? null,
  )},"oldest":${JSON.stringify(bounds?.oldest ?? null)}}`;
  return new Response(body, { headers: { ...HEADERS, "Content-Type": "application/json" } });
}
