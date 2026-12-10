import { EVE_EVENT_KEY, type EveEventState } from "@evetrace/shared";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { fetchActiveEvent } from "../services/eve-news";
import { defineJob } from "./types";

/**
 * Every half hour: is an in-game event running (Winter Nexus, Crimson Harvest …)? The home page
 * shows it with its artwork, and otherwise its own tile. A failed fetch keeps the last answer.
 */
export const eveEvent = defineJob({
  type: "eve-event",
  concurrency: 1,
  schedule: "7,37 * * * *",
  async run(_payload, ctx) {
    const event = await fetchActiveEvent(nowSec());
    kvSet(ctx.db, EVE_EVENT_KEY, { at: nowSec(), event } satisfies EveEventState);
    ctx.log(
      `[eve-event] ${event ? `${event.title} until ${new Date(event.endsAt * 1000).toISOString()}` : "none"}`,
    );
  },
});
