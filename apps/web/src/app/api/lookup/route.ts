import { lookupName, type NameLookup, nameLookupKey } from "@evetrace/shared";
import type { NextRequest } from "next/server";
import { kv, requestNameLookup } from "@/lib/data/db";
import { workerResponse } from "@/lib/worker-response";

/** A "nobody by that name" answer is asked again after this long: the pilot may be new. */
const MISS_TTL_S = 10 * 60;

export type LookupResponse = { status: "pending" } | ({ status: "ready" } & NameLookup);

/**
 * GET /api/lookup?name=…: look an exact name up in EVE, for a pilot, corporation or alliance the
 * search does not know yet. 202 `{ status: "pending" }` while the worker asks ESI (the client
 * asks again), then every match; a matched pilot is already stored by then.
 */
export function GET(request: NextRequest) {
  const name = lookupName(request.nextUrl.searchParams.get("name") ?? "");
  if (!name) return Response.json({ error: "not a valid EVE name" }, { status: 400 });
  const stored = kv<NameLookup>(nameLookupKey(name));
  const fresh = stored && (stored.value.hits.length > 0 || stored.value.at > Date.now() / 1000 - MISS_TTL_S);
  if (fresh) return workerResponse<LookupResponse>({ status: "ready", ...stored.value }, 60);
  requestNameLookup(name);
  return workerResponse<LookupResponse>({ status: "pending" }, 0);
}
