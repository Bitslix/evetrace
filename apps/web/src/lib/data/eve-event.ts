import "server-only";
import { EVE_EVENT_KEY, type EveEvent, type EveEventState } from "@evetrace/shared";
import { cacheLife } from "next/cache";
import { kv } from "./db";

/** The in-game event running now (the worker reads EVE Online's news every half hour), or null. */
export async function getEveEvent(): Promise<EveEvent | null> {
  "use cache";
  cacheLife("minutes");
  const event = kv<EveEventState>(EVE_EVENT_KEY)?.value.event ?? null;
  return event && event.endsAt > Date.now() / 1000 ? event : null;
}
