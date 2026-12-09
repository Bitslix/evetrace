import { getAltCandidates, getLinkedAlts } from "@/lib/data/alts";

/** Possible alts with the per-signal breakdown (JSON). */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/character/[id]/alts">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const candidates = await getAltCandidates(Number(id));
  // Listed for one of the candidates but not for this character: a chain, not a score of its own.
  const linked = candidates.length ? await getLinkedAlts(Number(id)) : [];
  return Response.json(
    {
      characterId: Number(id),
      disclaimer: "Indications from public data, not proof.",
      candidates,
      linked,
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
  );
}
