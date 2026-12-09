import { getCorpAltClusters } from "@/lib/data/alts";

/** Alt clusters among current members, read when the Alt clusters tab of the corporation page opens. */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/corporation/[id]/alt-clusters">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const data = await getCorpAltClusters(Number(id));
  return Response.json(data, { headers: { "Cache-Control": "public, max-age=600" } });
}
