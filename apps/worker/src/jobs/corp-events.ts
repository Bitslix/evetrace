import { detectMassMoves, massMoveThreshold, type Transition } from "@evetrace/analysis";
import { DOOMHEIM_CORP_ID, isNpcCorp } from "@evetrace/shared";
import { computePool } from "../compute/pool";
import { kvGet, kvSet } from "../lib/kv";
import { nowSec } from "../lib/util";
import { defineJob } from "./types";

const WINDOW = 3 * 86_400;
/** After the first full pass only recent moves are re-evaluated. */
const INCREMENTAL_DAYS = 45;

/** Bumped when the detection rule changes: the next run re-evaluates the whole history. */
const FULL_PASS_KEY = "corp-events:full-pass:v2";

/**
 * Detect mass exoduses / mass joins (at least half the corporation, never fewer than 5
 * characters, moving between the same two player corps within 3 days) from the employment
 * histories and store them in corp_events.
 */
export const detectCorpEvents = defineJob({
  type: "detect-corp-events",
  concurrency: 1,
  schedule: "40 */6 * * *",
  leaseSeconds: 1800,
  async run(_p, { db, log }) {
    const c = db.$client;
    const full = !kvGet<boolean>(db, FULL_PASS_KEY);
    const since = full ? 0 : nowSec() - INCREMENTAL_DAYS * 86_400;

    // Each stint's end paired with the character's next corporation.
    // Read on a compute thread: a window over the whole history (seconds) must not stall the loop.
    const transitions = await computePool(db).all<Transition>(
      `select character_id characterId, corporation_id fromCorpId, next_corp toCorpId, end_date at from (
         select character_id, corporation_id, end_date,
                lead(corporation_id) over (partition by character_id order by record_id) next_corp
         from char_corp_history
         where character_id in (select character_id from char_corp_history where end_date >= ?)
       ) where end_date >= ? and next_corp is not null`,
      since,
      since,
    );

    // Corp size at the event, counted over the same tracked characters the moves come from:
    // before an exodus starts (movers still inside) / after a mass join ends (joiners inside).
    const sizeAt = c.prepare(
      `select count(distinct character_id) n from char_corp_history
       where corporation_id = ? and is_deleted = 0 and start_date <= ? and (end_date is null or end_date >= ?)`,
    );
    const events = detectMassMoves(transitions, {
      windowSeconds: WINDOW,
      minCount: 5,
      ignoreCorp: (id) => isNpcCorp(id) || id === DOOMHEIM_CORP_ID,
      requiredCount: (e) => {
        const at = e.type === "mass_exodus" ? e.start - 1 : e.end;
        const { n } = sizeAt.get(e.corporationId, at, at) as { n: number };
        return massMoveThreshold(Math.max(n, e.count));
      },
    });

    const insert = c.prepare(
      `insert into corp_events (corporation_id, type, occurred_at, details_json) values (?, ?, ?, ?)`,
    );
    c.transaction(() => {
      c.prepare(
        `delete from corp_events where type in ('mass_exodus', 'mass_join') and occurred_at >= ?`,
      ).run(since);
      for (const e of events)
        insert.run(
          e.corporationId,
          e.type,
          e.start,
          JSON.stringify({
            otherCorpId: e.otherCorpId,
            count: e.characterIds.length,
            end: e.end,
            characterIds: e.characterIds.slice(0, 200),
          }),
        );
    })();
    if (full) kvSet(db, FULL_PASS_KEY, true);
    log(
      `[detect-corp-events] ${transitions.length} moves → ${events.length} events (${full ? "full" : "incremental"})`,
    );
  },
});
