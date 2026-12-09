import { getCharacterAlts } from "@/lib/data/alts";
import { workerResponse } from "@/lib/worker-response";

/**
 * Possible alts with the per-signal breakdown (JSON), and characters linked through them. Scored
 * by the worker: while it is not done the answer is 202 with `status: "pending"` and empty lists;
 * ask again a few seconds later.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/character/[id]/alts">) {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  const alts = getCharacterAlts(Number(id));
  const ready = alts.status === "ready";
  return workerResponse(
    {
      characterId: Number(id),
      disclaimer: "Indications from public data, not proof.",
      status: alts.status,
      computedAt: ready ? alts.computedAt : null,
      candidates: ready ? alts.data.candidates : [],
      // Listed for one of the candidates but not for this character: a chain, not a score of its own.
      linked: ready ? alts.data.linked : [],
    },
    300,
    { "Access-Control-Allow-Origin": "*" },
  );
}
