import { type Db, killmailFeed } from "@evetrace/db";
import { lt } from "drizzle-orm";
import { kvGet, kvSet } from "../lib/kv";
import { sleep } from "../lib/util";
import { ingestKillmail } from "../services/killmails";
import { type R2Z2Package, r2z2Fetch, r2z2Head } from "../services/zkill";
import { defineJob } from "./types";

/** If the stored position fell this far behind (worker was down), skip ahead. */
const MAX_BACKLOG = 20_000;
const RUN_SECONDS = 50;
/** zKillboard's advice when the next sequence is not there yet: wait 6 s, then ask for it again. */
const WAIT_MS = 6000;
/**
 * Misses in a row on the same sequence before sequence.json is asked whether it is a gap. That file
 * is for finding the start; polling it while caught up got the shared IP blocked.
 */
const GAP_MISSES = 10;
const DEFAULT_RETENTION_HOURS = 48;

/** Feed position, kept across runs and restarts (kv `r2z2:sequence`). */
interface FeedState {
  /** Next sequence to fetch. */
  seq: number;
  /** Last head seen in sequence.json; numbers below it that 404 are gaps. */
  head?: number;
  /** Misses in a row on `seq`. */
  misses?: number;
}

const STATE_KEY = "r2z2:sequence";

function retentionSeconds(): number {
  const hours = Number(process.env.KILLMAIL_FEED_RETENTION_HOURS);
  return (Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_RETENTION_HOURS) * 3600;
}

/** Keep the package exactly as R2Z2 served it, for GET /api/internal/killmails. */
function storeRaw(db: Db, pkg: R2Z2Package): void {
  db.insert(killmailFeed)
    .values({ seq: pkg.sequence_id, receivedAt: Math.floor(Date.now() / 1000), package: JSON.stringify(pkg) })
    .onConflictDoNothing()
    .run();
}

/** Drops raw packages older than KILLMAIL_FEED_RETENTION_HOURS (indexed on received_at). */
export function pruneKillmailFeed(db: Db, now = Date.now()): number {
  const cutoff = Math.floor(now / 1000) - retentionSeconds();
  return db.delete(killmailFeed).where(lt(killmailFeed.receivedAt, cutoff)).run().changes;
}

export interface FeedOptions {
  runMs?: number;
  waitMs?: number;
}

/**
 * Reads R2Z2 sequentially until the run's time is up. sequence.json is only asked when there is no
 * stored position, or when the next sequence stayed missing GAP_MISSES times in a row (a gap to skip,
 * or a feed that went quiet); a caught-up feed just waits and asks for the next number again.
 */
export async function readFeed(
  db: Db,
  log: (msg: string) => void,
  { runMs = RUN_SECONDS * 1000, waitMs = WAIT_MS }: FeedOptions = {},
): Promise<void> {
  const deadline = Date.now() + runMs;
  const pruned = pruneKillmailFeed(db);
  const stored = kvGet<FeedState>(db, STATE_KEY);
  const state: FeedState = stored ?? { seq: await r2z2Head() };
  if (!stored) state.head = state.seq;
  const save = () => kvSet(db, STATE_KEY, state);

  let ingested = 0;
  let skipped = 0;
  let discovered = 0;
  try {
    while (Date.now() < deadline) {
      const pkg = await r2z2Fetch(state.seq);
      if (pkg) {
        storeRaw(db, pkg);
        const r = ingestKillmail(db, pkg.esi, pkg.zkb);
        if (r.inserted) ingested++;
        discovered += r.newCharacters.length;
        state.seq = pkg.sequence_id + 1;
        state.misses = 0;
        save();
        continue; // host-gate keeps R2Z2 at 10 requests/s (limit: 15/s, else a one-hour ban)
      }
      // Below the last known head a missing number is a gap: move on.
      if (state.head !== undefined && state.seq < state.head) {
        skipped++;
        state.seq++;
        state.misses = 0;
        continue;
      }
      state.misses = (state.misses ?? 0) + 1;
      if (state.misses >= GAP_MISSES) {
        state.misses = 0;
        const missing = state.seq;
        const head = await r2z2Head();
        state.head = head;
        if (head - missing > MAX_BACKLOG) {
          log(`[killmail-feed] ${head - missing} behind, skipping to ${head - MAX_BACKLOG}`);
          state.seq = head - MAX_BACKLOG;
        } else if (missing - head > MAX_BACKLOG) {
          // Far beyond the head: the feed was renumbered. Start over at the head.
          log(`[killmail-feed] position ${missing} is past head ${head}, restarting there`);
          state.seq = head;
        } else if (missing < head) {
          skipped++; // a gap: the feed has moved on past this number
          state.seq++;
        }
        save();
        if (state.seq !== missing) continue;
      }
      await sleep(Math.min(waitMs, Math.max(0, deadline - Date.now()))); // caught up: wait for new kills
    }
  } finally {
    save();
  }
  if (ingested || skipped || pruned) {
    log(
      `[killmail-feed] stored=${ingested} skipped=${skipped} new-chars=${discovered} pruned=${pruned} seq=${state.seq} head=${state.head ?? "?"}`,
    );
  }
}

/**
 * Replaces cron/poll_r2.js. Reads the zKillboard R2Z2 feed sequentially and – unlike the old job,
 * which only harvested ids – stores every killmail with all participants and updates the
 * activity/co-pilot aggregates. The raw packages are also kept for a while (`killmail_feed`) and
 * handed to sister services through GET /api/internal/killmails, so only EVETrace polls R2Z2.
 * The position survives restarts (kv `r2z2:sequence`), and gaps are skipped instead of stalling
 * the feed.
 */
export default defineJob({
  type: "killmail-feed",
  concurrency: 1,
  schedule: "* * * * *",
  leaseSeconds: 120,
  run: (_p, { db, log }) => readFeed(db, log),
});
