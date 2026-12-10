import { isSsoState, type SsoVerifyResult, ssoVerifyKey } from "@evetrace/shared";
import { kv } from "@/lib/data/db";
import { workerResponse } from "@/lib/worker-response";

export type SsoResponse = { status: "pending" } | ({ status: "ready" } & SsoVerifyResult);

/**
 * GET /api/sso/<state>: how an EVE SSO login ended. 202 `{ status: "pending" }` while the worker
 * checks it with EVE Online, then the linked pilot or the reason it failed.
 */
export async function GET(_req: Request, { params }: RouteContext<"/api/sso/[state]">) {
  const { state } = await params;
  if (!isSsoState(state)) return Response.json({ error: "unknown login" }, { status: 400 });
  const stored = kv<SsoVerifyResult>(ssoVerifyKey(state));
  if (!stored) return workerResponse<SsoResponse>({ status: "pending" }, 0);
  return workerResponse<SsoResponse>({ status: "ready", ...stored.value }, 0);
}
