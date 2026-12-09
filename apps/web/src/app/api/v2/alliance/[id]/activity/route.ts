import { activityResponse } from "@/lib/activity-response";

/** Killmail activity profile, read when the Activity tab of the alliance page is opened. */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/alliance/[id]/activity">) {
  return activityResponse("alliance", (await ctx.params).id);
}
