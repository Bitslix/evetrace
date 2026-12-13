import { getCharacterAlts } from "@/lib/data/alts";
import { kv } from "@/lib/data/db";
import { getCharacterNetwork } from "@/lib/data/network";
import { getJobStatus } from "@/lib/data/queue";
import { hasUnnamed } from "@/lib/network-names";
import { workerResponse } from "@/lib/worker-response";

/**
 * The Network tab of the character page: alt candidates, co-pilots and opponents as a graph.
 * 202 with `{ status: "pending" }` while the worker scores the alts it hangs on, or while it pulls
 * the pilot's killmails from zKillboard (co-pilots and opponents come from them).
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/character/[id]/network">) {
  const { id: raw } = await ctx.params;
  if (!/^\d+$/.test(raw)) return Response.json({ error: "bad request" }, { status: 400 });
  const id = Number(raw);
  const alts = getCharacterAlts(id);
  if (alts.status === "pending") return workerResponse(alts, 0);
  // A pull that is only queued or running ends within moments; a deferred one is not waited for.
  const pull = getJobStatus("killmail-backfill", `killmail-backfill:character:${id}`).state;
  if (pull === "queued" || pull === "running") return workerResponse({ status: "pending" }, 0);
  const killsAt = kv(`killmail-backfill:character:${id}`)?.updatedAt ?? 0;
  const data = await getCharacterNetwork(id, alts.computedAt, killsAt);
  // A pilot met in a killmail moments ago may still lack its name: no browser caching then.
  return workerResponse({ status: "ready", data, computedAt: alts.computedAt }, hasUnnamed(data) ? 0 : 300);
}
