import "server-only";
import {
  ACTIVITY_COLUMN,
  ACTIVITY_PRECOMPUTE_MIN_ROWS,
  type ActivityData,
  activityProfileKey,
  buildActivityProfile,
} from "@evetrace/analysis";
import { cacheLife, cacheTag } from "next/cache";
import { all, get, type Kind, kv, requestActivityProfile } from "./db";

export type { ActivityData } from "@evetrace/analysis";

/** Killmail activity profile, computed live (see buildActivityProfile). */
/** `_version`: part of the cache key; the character page passes its last killmail pull from zKillboard. */
export async function getActivity(kind: Kind, id: number, _version = 0): Promise<ActivityData> {
  "use cache";
  cacheTag(`${kind}:${id}`, `activity:${kind}:${id}`);
  const data = buildActivityProfile({ all }, kind, id);
  // A big profile barely moves in a few minutes and is expensive to rebuild.
  if (data.totals.kills + data.totals.losses > 20_000) cacheLife("hours");
  else cacheLife("minutes");
  return data;
}

/** A stored profile older than this is still shown, while the worker is asked for a fresh one. */
const REFRESH_AFTER_S = 6 * 3600;

export type GroupActivity =
  | { status: "ready"; data: ActivityData; computedAt: number | null }
  /** Too big to compute on a visit and not stored yet: the worker has been asked for it. */
  | { status: "pending" };

/**
 * Activity profile of a corporation or alliance for its Activity tab. Big ones (see
 * ACTIVITY_PRECOMPUTE_MIN_ROWS) come from the worker's kv_cache, never from a live computation:
 * that took up to 5 s of a synchronous SQLite read, holding up the web server for every visitor.
 */
export function getGroupActivity(
  kind: "corporation" | "alliance",
  id: number,
): Promise<GroupActivity> | GroupActivity {
  const stored = kv<{ at: number; data: ActivityData }>(activityProfileKey(kind, id))?.value;
  if (stored) {
    if (Math.floor(Date.now() / 1000) - stored.at > REFRESH_AFTER_S) requestActivityProfile(kind, id);
    return { status: "ready", data: stored.data, computedAt: stored.at };
  }
  // Counting stops at the threshold, so this costs a few milliseconds even for the biggest.
  const rows =
    get<{ n: number }>(
      `select count(*) n from (select 1 from killmail_participants where ${ACTIVITY_COLUMN[kind]} = ? limit ?)`,
      id,
      ACTIVITY_PRECOMPUTE_MIN_ROWS,
    )?.n ?? 0;
  if (rows >= ACTIVITY_PRECOMPUTE_MIN_ROWS) {
    requestActivityProfile(kind, id);
    return { status: "pending" };
  }
  return getActivity(kind, id).then((data) => ({ status: "ready", data, computedAt: null }));
}
