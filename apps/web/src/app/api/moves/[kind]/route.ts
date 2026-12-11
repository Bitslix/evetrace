import type { NextRequest } from "next/server";
import { getMovePage, isMoveKind, moveQuery, refreshIncomplete } from "@/lib/data/moves";

/** Further pages of a /moves list, read by its endless scroll. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/moves/[kind]">) {
  const { kind } = await params;
  if (!isMoveKind(kind)) return Response.json({ error: "unknown list" }, { status: 404 });
  const sp = request.nextUrl.searchParams;
  const cursor = sp.get("cursor")?.slice(0, 64) ?? null;
  const data = await getMovePage(
    moveQuery(kind, { days: sp.get("days"), npc: sp.get("npc"), young: sp.get("young") }),
    cursor,
  );
  refreshIncomplete(data);
  return Response.json(data, { headers: { "Cache-Control": "public, max-age=30" } });
}
