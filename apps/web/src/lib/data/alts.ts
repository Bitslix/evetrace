import "server-only";
import {
  ALT_SCORING_REFRESH_S,
  type AltScoringKind,
  altScoring,
  altScoringKey,
  type CharacterAlts,
  CORP_ALTS_LIVE_MAX,
  type CorpAlts,
} from "@evetrace/analysis";
import { cacheLife, cacheTag } from "next/cache";
import { all, get, kv, requestAltScoring } from "./db";

export type {
  AltCandidate,
  AltCluster,
  CharacterAlts,
  CorpAlts,
  LinkedAlt,
  PairScore,
} from "@evetrace/analysis";

/** Live alt scoring on the web app's connection: only for small sets (compare page, small corps). */
const scoring = altScoring({ all });
export const { loadProfiles, scorePairs, sharedKills } = scoring;

export type WorkerResult<T> =
  | { status: "ready"; data: T; computedAt: number | null }
  /** Not stored yet: the worker has been asked for it. */
  | { status: "pending" };

const nowSec = () => Math.floor(Date.now() / 1000);

/** The worker's stored result; asks for a fresh one when missing or old (unless `request` is off). */
function stored<T>(kind: AltScoringKind, id: number, request: boolean): WorkerResult<T> | null {
  const hit = kv<{ at: number; data: T }>(altScoringKey(kind, id))?.value;
  if (request && (!hit || nowSec() - hit.at > ALT_SCORING_REFRESH_S)) requestAltScoring(kind, id);
  return hit ? { status: "ready", data: hit.data, computedAt: hit.at } : null;
}

/**
 * Possible alts of a character with the chains one step further, as stored by the worker. Scoring
 * reads every corp move, shared killmail and nearby fight of the character and of up to 600
 * candidates: up to ~10 s for an active pilot, so never on a visit. `request: false` only reads
 * (page render: crawlers must not queue work); the tab's fetch asks the worker.
 */
export function getCharacterAlts(id: number, request = true): WorkerResult<CharacterAlts> {
  return stored<CharacterAlts>("character", id, request) ?? { status: "pending" };
}

/**
 * Groups of current members that look like one player. A small corporation is scored on the
 * visit; a bigger one (seconds: up to 300 members pair-scored) by the worker.
 */
export function getCorpAltClusters(corpId: number): WorkerResult<CorpAlts> | Promise<WorkerResult<CorpAlts>> {
  const tracked =
    get<{ n: number }>(
      `select count(*) n from (select 1 from characters
       where corporation_id = ? and is_biomassed = 0 and name is not null limit ?)`,
      corpId,
      CORP_ALTS_LIVE_MAX + 1,
    )?.n ?? 0;
  if (tracked <= CORP_ALTS_LIVE_MAX)
    return liveCorpAltClusters(corpId).then((data) => ({ status: "ready", data, computedAt: null }));
  return stored<CorpAlts>("corporation", corpId, true) ?? { status: "pending" };
}

async function liveCorpAltClusters(corpId: number): Promise<CorpAlts> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`corporation:${corpId}`);
  return scoring.corpAltClusters(corpId);
}
