import "server-only";

/**
 * A result computed by the worker as JSON: 202 with `{ status: "pending" }` while it is not stored
 * yet (the client asks again, see useWorkerFetch), otherwise 200, cacheable for `maxAge` seconds.
 */
export function workerResponse<T extends { status: string }>(
  result: T,
  maxAge: number,
  headers: Record<string, string> = {},
): Response {
  if (result.status === "pending")
    return Response.json(result, { status: 202, headers: { ...headers, "Cache-Control": "no-store" } });
  return Response.json(result, { headers: { ...headers, "Cache-Control": `public, max-age=${maxAge}` } });
}
