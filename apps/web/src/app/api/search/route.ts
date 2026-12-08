import type { NextRequest } from "next/server";
import { search } from "@/lib/data/search";

export function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q")?.slice(0, 64) ?? "";
  const hits = q.trim().length >= 2 ? search(q) : [];
  return Response.json({ hits }, { headers: { "Cache-Control": "public, max-age=30" } });
}
