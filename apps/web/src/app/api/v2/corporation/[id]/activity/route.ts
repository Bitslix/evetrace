import { activityResponse } from "@/lib/activity-response";

/** Killmail activity profile, read when the Activity tab of the corporation page is opened. */
export async function GET(_req: Request, ctx: RouteContext<"/api/v2/corporation/[id]/activity">) {
  return activityResponse("corporation", (await ctx.params).id);
}
