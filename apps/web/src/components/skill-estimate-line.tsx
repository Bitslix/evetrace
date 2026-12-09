import { InfoIcon } from "lucide-react";
import type { ReactNode } from "react";
import { RefreshStatusHint, type StatusCopy } from "@/components/refresh-status";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SkillEstimateView } from "@/lib/data/skills";
import { fmtDate, fmtDateTime, fmtNum } from "@/lib/format";

/** While there is no value yet. */
const ESTIMATING: StatusCopy = {
  failed: "Skill estimate failed",
  failedTitle: "The worker gave up after several attempts. A later visit tries again.",
  running: "Estimating skill points now…",
  runningTitle: "The worker is reading this pilot's last killmails.",
  retrying: "Skill estimate failed",
  deferred: "Estimating skill points · waiting",
  deferredTitle:
    "Waiting for this pilot's latest killmails from zKillboard, a rate limit, or the next batch of older fits from ESI. It continues by itself.",
  queued: "Estimating skill points",
  queuedNoun: "estimates",
  idle: "Estimating skill points…",
  idleTitle: "The estimate is queued; the page fills in once the worker is done.",
};

/** Next to an existing value that is being recomputed (newer killmail, new SDE). */
const UPDATING: StatusCopy = {
  ...ESTIMATING,
  failed: "update failed",
  running: "updating…",
  retrying: "update failed",
  deferred: "updating · waiting",
  queued: "updating",
  idle: "updating…",
};

/** 12.4M, 850k */
function fmtSp(sp: number): string {
  if (sp >= 1e6) return `${(sp / 1e6).toFixed(sp >= 1e8 ? 0 : 1)}M`;
  if (sp >= 1e3) return `${Math.round(sp / 1e3)}k`;
  return fmtNum(sp);
}

const LABEL = "Min. skill points (est.)";

/**
 * Full-width row under the character's stat tiles: a lower bound for their skill points from the
 * ships, weapons and fitted modules on their killmails and the ships zKillboard lists them flying, or
 * how far its computation is.
 */
export function SkillEstimateLine({ view }: { view: SkillEstimateView }) {
  const { estimate, hasSkillData, killmailsChecked, status } = view;
  const busy = status.state !== "idle" && status.state !== "failed";

  let body: ReactNode;
  if (!estimate && !hasSkillData)
    body = <span className="text-sm text-muted-foreground">Skill data not imported yet</span>;
  else if (!estimate || (estimate.killmailsUsed + estimate.zkillShipTypes === 0 && busy))
    body = <RefreshStatusHint status={status} copy={ESTIMATING} className="text-sm text-muted-foreground" />;
  else if (estimate.killmailsUsed + estimate.zkillShipTypes === 0)
    body = killmailsChecked ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help items-center gap-1 text-sm" data-ui="carebear">
            <span className="font-medium text-amber-800 dark:text-amber-300">Possible carebear</span>
            <span className="text-muted-foreground">· no killmails on record, no skill data</span>
            <InfoIcon className="size-3.5 text-muted-foreground" />
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-96">
          Neither the live feed nor zKillboard has a single kill or loss for this pilot, in their whole life.
          Skill points cannot be estimated without killmails. Mining, hauling, trading or industry leave no
          killmails, nor does PvE as long as no ship is lost.
        </TooltipContent>
      </Tooltip>
    ) : (
      <span className="text-sm text-muted-foreground">No killmails seen yet – no estimate possible</span>
    );
  else
    body = (
      <>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex cursor-help items-center gap-1 text-lg font-medium tabular-nums">
              ≥ {fmtSp(estimate.minSp)} SP
              <InfoIcon className="size-3.5 text-muted-foreground" />
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-96">
            Lower bound from the ships, weapons and fitted modules on the pilot's{" "}
            {fmtNum(estimate.killmailsUsed)} stored killmails (the newest 1,000 at most)
            {estimate.zkillShipTypes > 0 &&
              ` and ${fmtNum(estimate.zkillShipTypes)} more ship types zKillboard lists them flying on kills`}
            , including all prerequisite skills ({fmtNum(estimate.minSp)} SP). Support skills and injected SP
            are invisible on killmails, so the real total is usually much higher; extracted SP can make it
            lower.
            {estimate.topTypeId !== null && (
              <> Largest contributor: {estimate.topTypeName ?? `#${estimate.topTypeId}`}.</>
            )}
          </TooltipContent>
        </Tooltip>
        <span className="text-xs text-muted-foreground" title={fmtDateTime(estimate.oldestKillmailAt)}>
          from {fmtNum(estimate.killmailsUsed)} killmail{estimate.killmailsUsed === 1 ? "" : "s"} since{" "}
          {fmtDate(estimate.oldestKillmailAt)}
          {estimate.zkillShipTypes > 0 && ` + ${fmtNum(estimate.zkillShipTypes)} ships on zKillboard`} ·{" "}
          {fmtNum(estimate.skillCount)} skills
          {estimate.unknownTypes > 0 &&
            ` · ${estimate.unknownTypes} unknown item${estimate.unknownTypes === 1 ? "" : "s"} ignored`}
        </span>
        {busy && (
          <RefreshStatusHint status={status} copy={UPDATING} className="text-xs text-muted-foreground" />
        )}
      </>
    );

  return (
    // The stats row gives every tile flex: 1 1 11rem; this one takes a line of its own.
    <div className="basis-full! justify-center!" data-ui="skill-estimate" data-state={status.state}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm text-muted-foreground">{LABEL}</span>
        {body}
      </div>
    </div>
  );
}
