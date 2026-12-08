import { apiV1Response, CORS } from "@/lib/api-v1-response";

/** Legacy API v1 with paging: /api/{type}/{id}/page/{n} (500 per page). */
export async function GET(_req: Request, ctx: RouteContext<"/api/[type]/[id]/page/[page]">) {
  const { type, id, page } = await ctx.params;
  return apiV1Response(type, id, page);
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}
