import { BadgeCheckIcon, InfoIcon } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { RefreshStatusHint, type StatusCopy } from "@/components/refresh-status";
import { TimeAgo } from "@/components/time-ago";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SkillEstimate, SkillEstimateView, VerifiedSkills } from "@/lib/data/skills";
import { fmtDate, fmtNum } from "@/lib/format";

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

/** The estimate in one sentence, for the tooltip of the verified value. */
function estimateNote(e: SkillEstimate | null): string {
  if (!e || e.killmailsUsed + e.zkillShipTypes === 0) return "";
  return ` The estimate from killmails was ≥ ${fmtSp(e.minSp)} SP.`;
}

/** Real skill points, read through the pilot's own EVE SSO login. */
function Verified({ v, estimate }: { v: VerifiedSkills; estimate: SkillEstimate | null }) {
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className="inline-flex cursor-help items-center gap-1.5 text-lg font-medium tabular-nums"
            data-ui="verified-sp"
          >
            {v.totalSp >= 1e6 ? `${(v.totalSp / 1e6).toFixed(1)}M` : fmtSp(v.totalSp)} SP
            <BadgeCheckIcon
              className={
                v.revokedAt ? "size-4 text-muted-foreground" : "size-4 text-emerald-600 dark:text-emerald-400"
              }
            />
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-96">
          {fmtNum(v.totalSp)} skill points
          {v.unallocatedSp > 0 && ` (${fmtNum(v.unallocatedSp)} unallocated)`}, read from EVE Online through
          the pilot's own login (EVE SSO), first linked on {fmtDate(v.verifiedAt)}.
          {v.revokedAt
            ? ` The link was revoked on ${fmtDate(v.revokedAt)}, so this value is no longer kept current.`
            : " Kept current while the link stands."}
          {estimateNote(estimate)}
        </TooltipContent>
      </Tooltip>
      <span className="text-xs text-muted-foreground">
        {v.revokedAt ? (
          <span className="text-amber-800 dark:text-amber-300">verification expired</span>
        ) : (
          "verified via EVE SSO"
        )}{" "}
        · updated <TimeAgo ts={v.fetchedAt} />
      </span>
    </>
  );
}

/** Fenris Creations' "LOG IN with EVE Online" button: links the pilot through EVE SSO. */
function VerifyButton({ characterId }: { characterId: number }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={`/auth/eve/login?return=${encodeURIComponent(`/character/${characterId}`)}`}
          className="ml-auto shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          data-ui="sso-login"
          rel="nofollow"
        >
          <Image
            src="/eve-sso-login-black-small.png"
            alt="Log in with EVE Online"
            width={195}
            height={30}
            className="block"
          />
        </a>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" className="max-w-80">
        <div className="space-y-1">
          <div className="font-medium">Is this your pilot? Verify it</div>
          <div className="opacity-80">
            Log in with EVE Online to show your real skill points here instead of the estimate. EVETrace asks
            only for your skill points, nothing else, and shows the total publicly on this page. You can
            revoke access at any time on EVE Online's third-party applications page.
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Full-width row under the character's stat tiles: a lower bound for their skill points from the
 * ships, weapons and fitted modules on their killmails and the ships zKillboard lists them flying, or
 * how far its computation is.
 */
export function SkillEstimateLine({
  view,
  characterId,
  roleLabel = null,
}: {
  view: SkillEstimateView;
  characterId: number;
  /** A role the pilot's name points to ("Possible cyno alt"): shown instead of "Possible carebear". */
  roleLabel?: string | null;
}) {
  const { estimate, verified, ssoEnabled, hasSkillData, killmailsChecked, status } = view;
  const busy = status.state !== "idle" && status.state !== "failed";

  let body: ReactNode;
  if (verified) body = <Verified v={verified} estimate={estimate} />;
  else if (!estimate && !hasSkillData)
    body = <span className="text-sm text-muted-foreground">Skill data not imported yet</span>;
  else if (!estimate || (estimate.killmailsUsed + estimate.zkillShipTypes === 0 && busy))
    body = <RefreshStatusHint status={status} copy={ESTIMATING} className="text-sm text-muted-foreground" />;
  else if (estimate.killmailsUsed + estimate.zkillShipTypes === 0)
    body = killmailsChecked ? (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex cursor-help items-center gap-1 text-sm" data-ui="carebear">
            <span className="font-medium text-amber-800 dark:text-amber-300">
              {roleLabel ?? "Possible carebear"}
            </span>
            <span className="text-muted-foreground">· no killmails on record, no skill data</span>
            <InfoIcon className="size-3.5 text-muted-foreground" />
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-96">
          Neither the live feed nor zKillboard has a single kill or loss for this pilot, in their whole life.
          Skill points cannot be estimated without killmails.
          {roleLabel && " The pilot's name points to that role; the badge in the header says more."} Mining,
          hauling, trading or industry leave no killmails, nor does PvE as long as no ship is lost. Neither
          does a scout or cyno alt who has never been caught: once a loss shows a cloak, a cyno or a covert
          ops hull, the header says so.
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
            {estimate.oldestKillmailAt !== null && ` since ${fmtDate(estimate.oldestKillmailAt)}`}
            {estimate.zkillShipTypes > 0 &&
              ` and ${fmtNum(estimate.zkillShipTypes)} more ship types zKillboard lists them flying on kills`}
            , including all prerequisite skills ({fmtNum(estimate.skillCount)} skills,{" "}
            {fmtNum(estimate.minSp)} SP). Support skills and injected SP are invisible on killmails, so the
            real total is usually much higher; extracted SP can make it lower.
            {estimate.topTypeId !== null && (
              <> Largest contributor: {estimate.topTypeName ?? `#${estimate.topTypeId}`}.</>
            )}
            {estimate.unknownTypes > 0 &&
              ` ${estimate.unknownTypes} unknown item${estimate.unknownTypes === 1 ? "" : "s"} ignored.`}
          </TooltipContent>
        </Tooltip>
        {busy && (
          <RefreshStatusHint status={status} copy={UPDATING} className="text-xs text-muted-foreground" />
        )}
      </>
    );

  return (
    // The stats row gives every tile flex: 1 1 11rem; this one takes a line of its own.
    <div className="basis-full! justify-center!" data-ui="skill-estimate" data-state={status.state}>
      {/* The text wraps inside its own column, so the login button keeps its place at the right. */}
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 sm:flex-nowrap">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-sm text-muted-foreground">{verified ? "Skill points" : LABEL}</span>
          {body}
        </div>
        {ssoEnabled && (!verified || verified.revokedAt) && <VerifyButton characterId={characterId} />}
      </div>
    </div>
  );
}
