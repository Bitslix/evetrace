import { type NameLookup, nameLookupKey } from "@evetrace/shared";
import { ensureEntities } from "../lib/entities";
import { kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { refreshCharacter, syncCorpHistory } from "../services/characters";
import { defineJob } from "./types";

const KINDS = [
  ["characters", "character"],
  ["corporations", "corporation"],
  ["alliances", "alliance"],
] as const;

/**
 * On-demand: a visitor searched for a name we do not know and asked us to look it up in EVE.
 * One `POST /universe/ids/` resolves the exact name; every match becomes a row. A pilot is fetched
 * right here (two ESI calls), so its profile is ready when the visitor lands on it; a corporation
 * or alliance gets a refresh job of its own, and its page waits for that. The result goes to
 * kv_cache `name-lookup:<name>`, an empty list when EVE knows nobody by that name.
 */
export const lookupNameJob = defineJob<{ name: string }>({
  type: "lookup-name",
  concurrency: 5,
  urgent: true,
  async run({ name }, ctx) {
    const res = await ctx.esi.ids([name]);
    // 400: a name ESI rejects outright, so nobody can have it.
    if (!res.ok && res.status !== 400)
      throw new Error(`ESI /universe/ids/ -> ${res.status} ${res.error ?? ""}`);
    const hits: NameLookup["hits"] = [];
    for (const [field, kind] of KINDS)
      for (const e of (res.ok && res.data[field]) || []) hits.push({ kind, id: e.id, name: e.name });

    for (const h of hits) ensureEntities(ctx.db, h.kind, [h.id]);
    for (const h of hits.filter((x) => x.kind === "character")) {
      await refreshCharacter(ctx, h.id);
      await syncCorpHistory(ctx, h.id);
    }
    for (const h of hits.filter((x) => x.kind !== "character"))
      ctx.queue.enqueue(
        `refresh-${h.kind}`,
        { id: h.id },
        {
          dedupeKey: `refresh-${h.kind}:${h.id}`,
          priority: 5,
          maxAttempts: 3,
        },
      );

    kvSet(ctx.db, nameLookupKey(name), { at: nowSec(), hits } satisfies NameLookup);
    ctx.log(`[lookup-name] "${name}": ${hits.map((h) => `${h.kind} ${h.id}`).join(", ") || "not in EVE"}`);
  },
});
