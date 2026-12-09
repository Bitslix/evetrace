import "server-only";
import { getGroupActivity } from "@/lib/data/activity";
import { workerResponse } from "@/lib/worker-response";

/**
 * The activity profile of a corporation or alliance as JSON, read when its Activity tab opens.
 * 202 with `{ status: "pending" }` while the worker computes a big one: the client asks again.
 */
export async function activityResponse(kind: "corporation" | "alliance", id: string): Promise<Response> {
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad request" }, { status: 400 });
  return workerResponse(await getGroupActivity(kind, Number(id)), 300);
}
