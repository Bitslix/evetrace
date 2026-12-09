import "server-only";
import { get } from "./db";
import { getJobStatus, type RefreshStatus } from "./queue";

export interface SkillEstimate {
  minSp: number;
  skillCount: number;
  killmailsUsed: number;
  /** Ship types from zKillboard's lifetime list beyond our own killmails. */
  zkillShipTypes: number;
  oldestKillmailAt: number | null;
  newestKillmailAt: number | null;
  topTypeId: number | null;
  topTypeName: string | null;
  unknownTypes: number;
  computedAt: number;
}

export interface SkillEstimateView {
  estimate: SkillEstimate | null;
  /** sde-import has filled the skill tables. */
  hasSkillData: boolean;
  /**
   * zKillboard was asked for this pilot's killmails at least once (killmail backfill ran). Only
   * then does "no killmails" mean none exist, not just none seen by the live feed.
   */
  killmailsChecked: boolean;
  /** The worker's skill-estimate job for this character (idle = none queued). */
  status: RefreshStatus;
}

/**
 * The character's skill point floor and where its (re)computation stands. Read live, never
 * cached: the line polls with router.refresh() until the worker has written it.
 */
export function getSkillEstimate(id: number): SkillEstimateView {
  const estimate =
    get<SkillEstimate>(
      `select e.min_sp minSp, e.skill_count skillCount, e.killmails_used killmailsUsed, e.zkill_ship_types zkillShipTypes,
         e.oldest_killmail_at oldestKillmailAt, e.newest_killmail_at newestKillmailAt,
         e.top_type_id topTypeId, t.name topTypeName, e.unknown_types unknownTypes, e.computed_at computedAt
       from character_skill_estimates e left join sde_types t on t.id = e.top_type_id
       where e.character_id = ?`,
      id,
    ) ?? null;
  const hasSkillData = Boolean(get<{ ok: number }>(`select 1 ok from sde_skill_ranks limit 1`));
  const killmailsChecked = Boolean(
    get<{ ok: number }>(`select 1 ok from kv_cache where key = ?`, `killmail-backfill:character:${id}`),
  );
  return {
    estimate,
    hasSkillData,
    killmailsChecked,
    status: getJobStatus("skill-estimate", `skill-estimate:${id}`),
  };
}
