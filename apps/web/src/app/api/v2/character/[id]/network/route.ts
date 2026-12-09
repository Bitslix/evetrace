import { getCharacterAlts } from "@/lib/data/alts";
import { getCharacterNetwork } from "@/lib/data/network";
import { workerResponse } from "@/lib/worker-response";

/**
 * The Network tab of the character page: alt candidates, co-pilots and opponents as a graph.
 * 202 with `{ status: "pending" }` while the worker scores the alts it hangs on.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/character/[id]/network">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const alts = getCharacterAlts(Number(id));
  if (alts.status === "pending") return workerResponse(alts, 0);
  const data = await getCharacterNetwork(Number(id), alts.computedAt);
  return workerResponse({ status: "ready", data, computedAt: alts.computedAt }, 300);
}
