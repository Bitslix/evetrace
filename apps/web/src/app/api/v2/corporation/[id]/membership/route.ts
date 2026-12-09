import { getCorporationMembership } from "@/lib/data/membership";

/** All-time membership series, read when "All time" is picked on the corporation's overview chart. */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/corporation/[id]/membership">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const data = await getCorporationMembership(Number(id), null);
  return Response.json(data, { headers: { "Cache-Control": "public, max-age=600" } });
}
