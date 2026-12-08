import { apiV1Response, CORS } from "@/lib/api-v1-response";

/** Legacy API v1: /api/{character|corplist|allilist|corpdeparted|corpjoined}/{id} */
export async function GET(_req: Request, ctx: RouteContext<"/api/[type]/[id]">) {
  const { type, id } = await ctx.params;
  return apiV1Response(type, id);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
