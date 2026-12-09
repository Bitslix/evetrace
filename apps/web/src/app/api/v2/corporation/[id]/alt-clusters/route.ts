import { getCorpAltClusters } from "@/lib/data/alts";
import { workerResponse } from "@/lib/worker-response";

/**
 * Alt clusters among current members, read when the Alt clusters tab of the corporation page
 * opens. 202 with `{ status: "pending" }` while the worker scores a big corporation.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/corporation/[id]/alt-clusters">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  return workerResponse(await getCorpAltClusters(Number(id)), 300);
}
