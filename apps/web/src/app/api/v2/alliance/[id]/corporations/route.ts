import type { NextRequest } from "next/server";
import { type AllianceCorpList, getAllianceCorps } from "@/lib/data/alliances";

const LISTS = new Set<AllianceCorpList>(["current", "joined", "departed"]);

/** One page of an alliance's corporations, read by the endless scroll of the alliance page. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/v2/alliance/[id]/corporations">) {
  const { id } = await ctx.params;
  const sp = request.nextUrl.searchParams;
  const list = (sp.get("list") ?? "current") as AllianceCorpList;
  const page = Math.max(1, Math.min(10_000, Number(sp.get("page")) || 1));
  if (!/^\d+$/.test(id) || !LISTS.has(list)) return Response.json({ error: "bad request" }, { status: 400 });
  const rows = await getAllianceCorps(Number(id), list, page);
  return Response.json({ rows, page }, { headers: { "Cache-Control": "public, max-age=60" } });
}
