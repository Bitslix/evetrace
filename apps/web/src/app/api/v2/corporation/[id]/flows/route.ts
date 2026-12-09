import { getCorporationFlows } from "@/lib/data/membership";

/** All-time member flows, read when "All time" is picked on the Flows tab of the corporation page. */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/corporation/[id]/flows">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const data = await getCorporationFlows(Number(id), null);
  return Response.json(data, { headers: { "Cache-Control": "public, max-age=600" } });
}
