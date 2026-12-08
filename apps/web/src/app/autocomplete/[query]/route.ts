import { autocomplete } from "@/lib/data/api-v1";

/** Legacy autocomplete endpoint (devbridge format) used by old browser extensions/tools. */
export async function GET(_req: Request, ctx: RouteContext<"/autocomplete/[query]">) {
  const { query } = await ctx.params;
  const q = decodeURIComponent(query).trim().slice(0, 64);
  if (q.length < 2) return Response.json({ suggestions: [] });
  return Response.json(autocomplete(q), {
    headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" },
  });
}
