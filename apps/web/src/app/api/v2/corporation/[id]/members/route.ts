import type { NextRequest } from "next/server";
import { getCorporationMembers, MEMBER_QUERY_MAX, type MemberListKind } from "@/lib/data/corporations";

const LISTS = new Set<MemberListKind>(["current", "joined", "departed"]);

export async function GET(request: NextRequest, ctx: RouteContext<"/api/v2/corporation/[id]/members">) {
  const { id } = await ctx.params;
  const sp = request.nextUrl.searchParams;
  const list = (sp.get("list") ?? "current") as MemberListKind;
  const page = Math.max(1, Math.min(10_000, Number(sp.get("page")) || 1));
  if (!/^\d+$/.test(id) || !LISTS.has(list)) return Response.json({ error: "bad request" }, { status: 400 });
  const q = (sp.get("q") ?? "").trim().slice(0, MEMBER_QUERY_MAX);
  const rows = await getCorporationMembers(Number(id), list, page, q);
  return Response.json({ rows, page });
}
