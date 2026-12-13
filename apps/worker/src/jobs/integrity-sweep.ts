import { defineJob } from "./types";

/** Rows handed back per kind and run: keeps each write short; the rest follows 6 h later. */
const LIMIT = 5000;
const HOUR = 3600;

/**
 * Every 6 hours: look for characters, corporations and alliances that count as fetched but hold
 * no data, and hand them back to the minute sweeps (last_esi_update = null puts them first).
 * New entities are named and fetched by those sweeps within a minute or two; what this catches is
 * a fetch that was marked done without its data, as the discovery probe's dropped answers were
 * (0014_repair_unfilled_characters). The refreshes ask ESI without the ETag for such rows, so a
 * stored ETag cannot answer 304 again. It also logs what the sweeps have left for over an hour.
 */
export const integritySweep = defineJob({
  type: "integrity-sweep",
  concurrency: 1,
  // Off the hour of the nightly backup (00:00) and the daily ESI downtime (11:00).
  schedule: "30 1-23/6 * * *",
  leaseSeconds: 300,
  async run(_p, ctx) {
    const c = ctx.db.$client;
    const requeue = (table: string, empty: string) =>
      c
        .prepare(
          `update ${table} set last_esi_update = null where id in (
             select id from ${table} where last_esi_update is not null and (${empty}) limit ?)`,
        )
        .run(LIMIT).changes;
    // ESI always sends a birthday: a living character without one was marked fetched for nothing
    // (also the "Character 123" placeholders of a /universe/names miss).
    const chars = requeue("characters", "is_biomassed = 0 and birthday is null");
    const corps = requeue("corporations", "name is null or ticker is null");
    const alliances = requeue("alliances", "name is null or ticker is null");

    const old = `created_at < unixepoch() - ${HOUR}`;
    const behind = c
      .prepare(
        `select (select count(*) from characters where name is null and ${old}) chars,
                (select count(*) from corporations where (name is null or last_esi_update is null) and ${old}) corps,
                (select count(*) from alliances where (name is null or last_esi_update is null) and ${old}) alliances`,
      )
      .get() as { chars: number; corps: number; alliances: number };

    ctx.log(
      `[integrity-sweep] handed back to the sweeps: chars=${chars} corps=${corps} alliances=${alliances}; ` +
        `unnamed or unfetched for over 1 h: chars=${behind.chars} corps=${behind.corps} alliances=${behind.alliances}`,
    );
  },
});
