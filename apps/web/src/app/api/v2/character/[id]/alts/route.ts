import { getAltCandidates } from "@/lib/data/alts";

/** Possible alts with the per-signal breakdown (JSON). */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/character/[id]/alts">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const candidates = await getAltCandidates(Number(id));
  return Response.json(
    {
      characterId: Number(id),
      disclaimer: "Indications from public data, not proof.",
      candidates,
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
