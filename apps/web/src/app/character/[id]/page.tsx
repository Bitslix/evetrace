import {
  corpHopper,
  DODGE_LABEL,
  type DodgeLevel,
  dodgeHint,
  HOPPER_LABEL,
  type HopperLevel,
  hopperHint,
  NAMED_ROLE_DESCRIPTION,
  type PilotRole,
  PVP_LEVEL_LABEL,
  pvpProfile,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
} from "@evetrace/analysis";
import { isNpcCorp } from "@evetrace/shared";
import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityPanel, ActivitySummary } from "@/components/activity-panel";
import { AutoRefresh } from "@/components/auto-refresh";
import { ChangeLog } from "@/components/change-log";
import { CharacterAltsPanel } from "@/components/character-alts-panel";
import { CharacterTimeline } from "@/components/charts/character-timeline";
import { CorpHistoryTable } from "@/components/corp-history-table";
import { DossierPanel, DossierTabs } from "@/components/dossier-tabs";
import { EntityHeader } from "@/components/entity/entity-header";
import { EntityLink } from "@/components/entity/entity-link";
import type { NamePending } from "@/components/entity/pending-name";
import { LazyNetworkPanel } from "@/components/lazy-network-panel";
import { OWNERSHIP_LABEL, OwnershipCard } from "@/components/ownership-card";
import { EntityPageSkeleton } from "@/components/page-skeleton";
import { PendingEntity } from "@/components/pending";
import { PvpPanel, pvpSummary } from "@/components/pvp-panel";
import { describeStatus, ESI_FETCH_COPY, type StatusCopy } from "@/components/refresh-status";
import { SecStatus } from "@/components/sec-status";
import { SkillEstimateLine } from "@/components/skill-estimate-line";
import { Stat } from "@/components/stat";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type ActivityData, getActivity } from "@/lib/data/activity";
import { getCharacterAlts } from "@/lib/data/alts";
import { type CharacterPage, getCharacterPage } from "@/lib/data/characters";
import {
  kv,
  requestKillmailBackfill,
  requestRefresh,
  requestSkillEstimate,
  requestVerifiedSkills,
  requestZkillStats,
} from "@/lib/data/db";
import { getOwnership, type Ownership } from "@/lib/data/ownership";
import { getPvpView, type PvpView } from "@/lib/data/pvp";
import { getJobStatus, getRefreshStatus, type RefreshStatus } from "@/lib/data/queue";
import { getPilotRole, type PilotRoleView } from "@/lib/data/roles";
import { getSkillEstimate, type SkillEstimateView } from "@/lib/data/skills";
import {
  getCharacterTimeline,
  type CharacterTimeline as TimelineData,
  withLifetimeKills,
} from "@/lib/data/timeline";
import { type CharacterWars, getCharacterWars } from "@/lib/data/wars";
import { fmtDate, fmtDateTime, fmtDuration, fmtIsk, fmtNum, fmtRelative } from "@/lib/format";
import { YOUNG_SECONDS } from "@/lib/move-kinds";
import { plausibleId, resolveIdParam } from "@/lib/route-id";
import { pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

const DAY = 86_400;

const KILLMAILS_COPY: StatusCopy = {
  failed: "Loading killmails from zKillboard failed",
  failedTitle: "The worker gave up after several attempts. A later visit tries again.",
  running: "Loading killmails from zKillboard now…",
  runningTitle: "The worker is fetching this pilot's killmails; the timeline fills in by itself.",
  retrying: "Loading killmails from zKillboard failed",
  deferred: "Loading killmails · waiting for zKillboard",
  deferredTitle: "zKillboard allows one request per second; the worker continues by itself.",
  queued: "Loading killmails from zKillboard",
  queuedNoun: "zKillboard requests",
  idle: "Loading killmails from zKillboard…",
  idleTitle: "The fetch is queued; the timeline fills in once the worker is done.",
};

const WAITING = new Set<RefreshStatus["state"]>(["queued", "running", "deferred", "retrying"]);

/**
 * The worker's zKillboard fetches that feed the Killmails lane (our latest killmails, the lifetime
 * monthly totals): the one still to come, running first. null when both are done.
 */
function killmailFetch(id: number, stats: RefreshStatus): RefreshStatus | null {
  const pull = getJobStatus("killmail-backfill", `killmail-backfill:character:${id}`);
  const waiting = [pull, stats].filter((s) => WAITING.has(s.state));
  return waiting.find((s) => s.state === "running") ?? waiting[0] ?? null;
}

/**
 * The role badge waits for what can still change it: zKillboard's killmails (most losses of a
 * pilot new to us), its lifetime kill count and the fits of older losses (fetched with the skill
 * estimate). The page polls while those jobs run, so the badge appears once they are in, instead
 * of switching from one role to another. A source whose job gave up counts as in.
 */
function roleSettled(id: number, role: PilotRoleView, skills: SkillEstimateView, pvp: PvpView): boolean {
  const pull = getJobStatus("killmail-backfill", `killmail-backfill:character:${id}`);
  const killmails = skills.killmailsChecked || pull.state === "failed";
  const stats = pvp.fetchedAt !== null || pvp.status.state === "failed";
  const fits = role.missingFits === 0 || !skills.hasSkillData || skills.status.state === "failed";
  return killmails && stats && fits;
}

export async function generateMetadata({ params }: PageProps<"/character/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return { title: "Character" };
  const data = await getCharacterPage(Number(id));
  const path = `/character/${id}`;
  if (!data)
    return pageMetadata({ title: `Character ${id}`, description: SITE_DESCRIPTION, path, noindex: true });
  const { info, history, totals } = data;
  const name = info.name ?? `Character ${id}`;
  const where = info.is_biomassed
    ? "Biomassed"
    : [
        info.corp_name && `${info.corp_name}${info.corp_ticker ? ` [${info.corp_ticker}]` : ""}`,
        info.alli_name,
      ]
        .filter(Boolean)
        .join(" · ");
  const facts = [
    info.birthday && `Born ${fmtDate(info.birthday)}`,
    `${new Set(history.map((h) => h.corporation_id)).size} corporations`,
    totals.kills + totals.losses > 0 && `${fmtNum(totals.kills)} kills / ${fmtNum(totals.losses)} losses`,
  ].filter(Boolean);
  return pageMetadata({
    title: name,
    path,
    type: "profile",
    description: `${name}${where ? ` – ${where}` : ""}. ${facts.join(", ")}. Corp history, timeline, activity and possible alts.`,
  });
}

export default function Page({ params }: PageProps<"/character/[id]">) {
  return (
    <Suspense fallback={<EntityPageSkeleton />}>
      <CharacterView params={params} />
    </Suspense>
  );
}

async function CharacterView({ params }: { params: PageProps<"/character/[id]">["params"] }) {
  const raw = (await params).id;
  // Sync SQLite reads, job inserts and Date.now() below must stay out of the static shell.
  await io();
  const id = resolveIdParam("character", raw);
  const data = await getCharacterPage(id);
  if (!data) {
    if (!plausibleId("character", id)) notFound();
    requestRefresh("character", id);
    return <PendingEntity kind="character" id={id} status={getRefreshStatus("character", id)} />;
  }
  if (data.info.last_esi_update === null || data.info.history_stale) requestRefresh("character", id);
  requestKillmailBackfill("character", id);
  requestSkillEstimate(id);
  requestZkillStats(id);
  requestVerifiedSkills(id);
  // Alts and the network are scored by the worker and fetched when their tab opens; only a count
  // already stored is shown here (a page view queues no scoring: crawlers would flood the queue).
  const storedAlts = getCharacterAlts(id, false);
  const altCount = storedAlts.status === "ready" ? storedAlts.data.candidates.length : null;
  // The last killmail pull from zKillboard: part of the cache keys below, so the timeline and the
  // activity row show the pulled killmails as soon as the worker is done, not minutes later.
  const killsAt = kv(`killmail-backfill:character:${id}`)?.updatedAt ?? 0;
  const [timeline, activity, ownership, wars, skills, pvp] = await Promise.all([
    getCharacterTimeline(id, killsAt),
    getActivity("character", id, killsAt),
    getOwnership(id),
    getCharacterWars(
      id,
      data.history.map((h) => ({
        corporation_id: h.corporation_id,
        start_date: h.start_date,
        end_date: h.end_date,
        is_npc: h.is_npc,
      })),
    ),
    getSkillEstimate(id),
    getPvpView(id),
  ]);
  const verdict = getPilotRole(id, data.info.name, pvp.stats);
  const role = verdict && roleSettled(id, verdict, skills, pvp) ? verdict : null;
  return (
    <CharacterDetails
      data={data}
      timeline={timeline}
      activity={activity}
      altCount={altCount}
      ownership={ownership}
      wars={wars}
      skills={skills}
      pvp={pvp}
      role={role}
      roleHeld={verdict !== null && role === null}
    />
  );
}

interface Flag {
  label: string;
  hint: string;
  tone: "danger" | "warn" | "info";
}

const HOPPER_TONE: Record<HopperLevel, Flag["tone"]> = { possible: "info", hopper: "warn", serial: "danger" };

/** Heuristic risk flags – shown as badges in the header. */
const DODGE_TONE: Record<DodgeLevel, Flag["tone"]> = { possible: "warn", dodger: "danger" };

function riskFlags({ info, history }: CharacterPage, wars: CharacterWars, now: number): Flag[] {
  const flags: Flag[] = [];
  if (info.is_biomassed)
    flags.push({ label: "Biomassed", hint: "Character was deleted (Doomheim).", tone: "danger" });
  const current = history[0];
  if (
    current &&
    !current.end_date &&
    now - current.start_date < 14 * DAY &&
    !isNpcCorp(current.corporation_id)
  )
    flags.push({
      label: "New in corp",
      hint: `Joined the current corporation ${fmtRelative(current.start_date, now)}.`,
      tone: "warn",
    });
  if (info.birthday && now - info.birthday < YOUNG_SECONDS)
    flags.push({
      label: "Young character",
      hint: `Created ${fmtRelative(info.birthday, now)}.`,
      tone: "warn",
    });
  const hopper = corpHopper(
    history.map((h) => ({
      corporationId: h.corporation_id,
      start: h.start_date,
      end: h.end_date,
      npc: Boolean(h.is_npc),
    })),
    now,
  );
  if (hopper)
    flags.push({
      label: HOPPER_LABEL[hopper.level],
      hint: hopperHint(hopper),
      tone: HOPPER_TONE[hopper.level],
    });
  const dodge = wars.dodging;
  if (dodge.level)
    flags.push({ label: DODGE_LABEL[dodge.level], hint: dodgeHint(dodge), tone: DODGE_TONE[dodge.level] });
  const shortStays = history.filter(
    (h) => !h.is_npc && h.end_date && h.end_date - h.start_date < 7 * DAY,
  ).length;
  if (shortStays >= 3)
    flags.push({
      label: `${shortStays}× short stay`,
      hint: "Left player corps within 7 days.",
      tone: "warn",
    });
  if (info.corporation_id && isNpcCorp(info.corporation_id) && !info.is_biomassed)
    flags.push({ label: "NPC corp", hint: "Currently in an NPC corporation.", tone: "info" });
  if (info.faction_id)
    flags.push({
      label: info.faction_name ?? "Faction warfare",
      hint: "Enlisted in faction warfare.",
      tone: "info",
    });
  return flags;
}

/** Explorers and industrial cynos do ordinary work; the other roles are worth a warning. */
const ROLE_TONE: Record<PilotRole, Flag["tone"]> = {
  cyno: "warn",
  "covert-cyno": "warn",
  "industrial-cyno": "info",
  "ganker-scout": "warn",
  bubble: "warn",
  scout: "warn",
  explorer: "info",
};

/**
 * What the pilot's losses and name say they fly for, linked to the newest killmail that shows it.
 * From the name alone ("Bob Cyno") there is no killmail to link.
 */
function RoleBadge({ role, now }: { role: PilotRoleView; now: number }) {
  const latest = role.evidence[0];
  const named = role.nameWord && <>The name contains “{role.nameWord}”. </>;
  const badge = (
    <Badge variant="outline" className={toneClass[ROLE_TONE[role.role]]}>
      {ROLE_LABEL[role.role]}
      <span className="font-normal opacity-75">· {latest ? fmtRelative(latest.time, now) : "by name"}</span>
    </Badge>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        {latest ? (
          <a
            href={`https://zkillboard.com/kill/${latest.killmailId}/`}
            target="_blank"
            rel="noopener noreferrer"
            data-ui="role-badge"
            data-role={role.role}
          >
            {badge}
          </a>
        ) : (
          <span className="cursor-help" data-ui="role-badge" data-role={role.role}>
            {badge}
          </span>
        )}
      </TooltipTrigger>
      <TooltipContent className="max-w-96">
        {latest ? (
          <div className="space-y-1.5">
            <div>{ROLE_DESCRIPTION[role.role]}</div>
            <ul className="space-y-0.5 opacity-90">
              {role.evidence.map((e) => (
                <li key={e.killmailId}>
                  Lost {e.shipName ? `${/^[AEIOU]/.test(e.shipName) ? "an" : "a"} ${e.shipName}` : "a ship"}
                  {e.moduleName && ` with ${e.moduleName}`}
                  {e.systemName && ` in ${e.systemName}`} on {fmtDate(e.time)}
                </li>
              ))}
            </ul>
            <div className="opacity-75">
              {named}
              {fmtNum(role.matching)} of {fmtNum(role.losses)} losses on record fit the pattern;{" "}
              {fmtNum(role.kills)} kill{role.kills === 1 ? "" : "s"} in total. An indication from killmails,
              not proof. Click for the latest killmail.
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div>
              {named}
              {NAMED_ROLE_DESCRIPTION[role.role === "scout" ? "scout" : "cyno"]}
            </div>
            <div className="opacity-75">
              No loss on record shows it yet; {fmtNum(role.kills)} kill{role.kills === 1 ? "" : "s"} in total.
              An indication from the name only, not proof.
            </div>
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}

const roman = (n: number | null) => (n ? (["", "I", "II", "III", "IV", "V"][n] ?? String(n)) : "");

const toneClass: Record<Flag["tone"], string> = {
  danger: "bg-red-500/15 text-red-700 dark:text-red-300",
  warn: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  info: "",
};

function CharacterDetails({
  data,
  timeline,
  activity,
  altCount,
  ownership,
  wars,
  skills,
  pvp,
  role,
  roleHeld,
}: {
  data: CharacterPage;
  timeline: TimelineData;
  activity: ActivityData;
  /** Possible alts already scored, null when not yet. */
  altCount: number | null;
  ownership: Ownership;
  wars: CharacterWars;
  skills: SkillEstimateView;
  pvp: PvpView;
  role: PilotRoleView | null;
  /** A role is found but waits for data still coming in (see roleSettled). */
  roleHeld: boolean;
}) {
  const { info, history, changes, totals, secHistory } = data;
  const now = Math.floor(Date.now() / 1000);
  const flags = riskFlags(data, wars, now);
  const pvpLevel = pvpProfile(pvp.stats);
  // zKillboard's lifetime totals beat our own table, which only holds the latest few hundred.
  const lifetime = pvp.stats?.totals;
  // Still pulling killmails from zKillboard: the Killmails lane says so and the page polls until done.
  const fetching = killmailFetch(info.id, pvp.status);
  const fetchHint = fetching ? describeStatus(fetching, now, KILLMAILS_COPY) : null;
  // Corps and alliances not named yet: say in their tooltip what the worker is doing about it
  // (this pilot's own fetch also fetches its new corp) and that the page fills them in.
  const ownFetch = data.filling ? getRefreshStatus("character", info.id) : null;
  const names: NamePending = {
    live: data.filling,
    status:
      ownFetch && WAITING.has(ownFetch.state) ? describeStatus(ownFetch, now, ESI_FETCH_COPY).text : null,
  };
  const corpLabel = (id: number) => {
    const h = history.find((x) => x.corporation_id === id);
    return h?.corp_ticker ? `[${h.corp_ticker}]` : (h?.corp_name ?? `#${id}`);
  };
  const dodges = wars.dodging.events.map((e) => ({
    t: e.left,
    label:
      e.kind === "sat-out"
        ? `Left ${corpLabel(e.corporationId)} during a war, rejoined ${fmtDate(e.returned ?? e.warEnd)} after it ended`
        : `Left ${corpLabel(e.corporationId)} ${fmtDuration(e.left - e.warStart)} after it went to war`,
  }));
  const playerStints = history.filter((h) => !h.is_npc && h.end_date);
  const avgStay = playerStints.length
    ? playerStints.reduce((s, h) => s + ((h.end_date ?? now) - h.start_date), 0) / playerStints.length
    : null;
  const distinctCorps = new Set(history.map((h) => h.corporation_id)).size;
  const current = history.find((h) => !h.end_date);
  const secMin = secHistory.length ? Math.min(...secHistory.map((s) => s.value)) : null;
  const secMax = secHistory.length ? Math.max(...secHistory.map((s) => s.value)) : null;

  return (
    <div className="space-y-6">
      {/* A corp or alliance new to us gets its name within about a minute: poll until it is there
          (the killmail poll below already re-renders the page while it runs). */}
      {data.filling && !fetchHint?.pollMs && <AutoRefresh intervalMs={4000} maxTries={45} />}
      {/* The skill line polls while fits are fetched, except for verified pilots: poll for the role. */}
      {roleHeld && !data.filling && !fetchHint?.pollMs && skills.verified && (
        <AutoRefresh intervalMs={5000} maxTries={60} />
      )}
      <EntityHeader
        kind="character"
        id={info.id}
        updating={
          info.last_esi_update === null || info.history_stale ? getRefreshStatus("character", info.id) : null
        }
        title={info.name ?? `#${info.id}`}
        subtitle={
          <>
            <EntityLink
              kind="corporation"
              id={info.corporation_id}
              name={info.corp_name}
              ticker={info.corp_ticker}
              pending={names}
            />
            {info.alliance_id && (
              <EntityLink
                kind="alliance"
                id={info.alliance_id}
                name={info.alli_name}
                ticker={info.alli_ticker}
                pending={names}
              />
            )}
            {info.title && (
              <span className="text-muted-foreground italic">“{info.title.replace(/<[^>]+>/g, "")}”</span>
            )}
          </>
        }
        badges={[
          info.omega_seen_at && info.omega_killmail_id && (
            <Tooltip key="omega">
              <TooltipTrigger asChild>
                <a
                  href={`https://zkillboard.com/kill/${info.omega_killmail_id}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-ui="omega-badge"
                >
                  <Badge variant="outline" className="bg-sky-500/15 text-sky-800 dark:text-sky-300">
                    Omega
                    <span className="font-normal opacity-75">· {fmtRelative(info.omega_seen_at, now)}</span>
                  </Badge>
                </a>
              </TooltipTrigger>
              <TooltipContent className="max-w-72">
                {info.omega_type_name ?? "A ship or module"} on {fmtDate(info.omega_seen_at)} needs{" "}
                {info.omega_skill_name ?? "a skill"} {roman(info.omega_skill_level)}, beyond what an alpha
                clone can train. ESI does not publish clone state, so this is the latest killmail proof; the
                character may have lapsed to alpha since. Click for the killmail.
              </TooltipContent>
            </Tooltip>
          ),
          (pvpLevel.level === "occasional" ||
            pvpLevel.level === "experienced" ||
            pvpLevel.level === "veteran") && (
            <Tooltip key="pvp">
              <TooltipTrigger asChild>
                <a href="#pewpew" data-ui="pvp-badge">
                  <Badge
                    variant="outline"
                    className={pvpLevel.level === "occasional" ? "" : toneClass.danger}
                  >
                    {PVP_LEVEL_LABEL[pvpLevel.level]}
                  </Badge>
                </a>
              </TooltipTrigger>
              <TooltipContent className="max-w-80">
                {pvpSummary(pvpLevel)}. Lifetime record from zKillboard; details under PewPew.
              </TooltipContent>
            </Tooltip>
          ),
          role && <RoleBadge key="role" role={role} now={now} />,
          ownership.verdict !== "none" && (
            <Tooltip key="ownership">
              <TooltipTrigger asChild>
                <a href="#changes" data-ui="ownership-badge">
                  <Badge variant="outline" className={toneClass.warn}>
                    {OWNERSHIP_LABEL[ownership.verdict]}?
                  </Badge>
                </a>
              </TooltipTrigger>
              <TooltipContent className="max-w-80">
                {ownership.signals.map((s) => s.label).join(" · ")}. An indication from public forum posts and
                killmail patterns, not proof of a transfer. Details under Changes.
              </TooltipContent>
            </Tooltip>
          ),
          ...flags.map((f) => (
            <Tooltip key={f.label}>
              <TooltipTrigger asChild>
                <Badge variant="outline" className={toneClass[f.tone]}>
                  {f.label}
                </Badge>
              </TooltipTrigger>
              <TooltipContent>{f.hint}</TooltipContent>
            </Tooltip>
          )),
        ]}
        stats={
          <>
            <Stat label="Born">
              <span title={fmtDateTime(info.birthday)}>{fmtDate(info.birthday)}</span>
              {info.birthday && (
                <span className="ml-1 text-xs text-muted-foreground">
                  ({fmtDuration(now - info.birthday)})
                </span>
              )}
            </Stat>
            <Stat label="Security status">
              <SecStatus value={info.security_status} />
              {secMin !== null && secMax !== null && secMin !== secMax && (
                <span className="ml-1 text-xs text-muted-foreground">
                  ({secMin.toFixed(1)} … {secMax.toFixed(1)})
                </span>
              )}
            </Stat>
            <Stat label="In corp since">
              {current ? (
                <span title={fmtDateTime(current.start_date)}>{fmtDuration(now - current.start_date)}</span>
              ) : (
                "–"
              )}
            </Stat>
            <Stat label="Corporations">
              {fmtNum(distinctCorps)}
              {avgStay !== null && (
                <span className="ml-1 text-xs text-muted-foreground">⌀ {fmtDuration(avgStay)}</span>
              )}
            </Stat>
            <Stat label="Kills / losses">
              <span title={lifetime ? "Lifetime, from zKillboard" : "Killmails on record here"}>
                <span className="text-emerald-700 dark:text-emerald-400">
                  {fmtNum(lifetime ? lifetime.shipsDestroyed : totals.kills)}
                </span>{" "}
                /{" "}
                <span className="text-red-700 dark:text-red-400">
                  {fmtNum(lifetime ? lifetime.shipsLost : totals.losses)}
                </span>
              </span>
              {(lifetime
                ? lifetime.iskDestroyed + lifetime.iskLost
                : totals.isk_destroyed + totals.isk_lost) > 0 && (
                <span className="ml-1 text-xs text-muted-foreground">
                  {fmtIsk(lifetime ? lifetime.iskDestroyed : totals.isk_destroyed)} /{" "}
                  {fmtIsk(lifetime ? lifetime.iskLost : totals.isk_lost)}
                </span>
              )}
            </Stat>
            <Stat label="Last killmail">
              <span title={fmtDateTime(info.last_killmail_at)}>
                {fmtRelative(info.last_killmail_at, now)}
              </span>
            </Stat>
            <SkillEstimateLine
              view={skills}
              characterId={info.id}
              roleLabel={role ? ROLE_LABEL[role.role] : null}
            />
          </>
        }
      />

      <ActivitySummary data={activity} compact lifetime={pvp.stats ? pvpLevel : null} />

      <DossierTabs defaultValue="timeline">
        <TabsList>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="alts">Possible alts{altCount === null ? "" : ` (${altCount})`}</TabsTrigger>
          <TabsTrigger value="pewpew">PewPew</TabsTrigger>
          <TabsTrigger value="network">Network</TabsTrigger>
          <TabsTrigger value="history">Corporation history ({history.length})</TabsTrigger>
          <TabsTrigger value="changes">Changes ({changes.length + ownership.listings.length})</TabsTrigger>
        </TabsList>
        <DossierPanel value="timeline" label="Timeline">
          <Card>
            <CardContent>
              <CharacterTimeline
                data={{ ...timeline, kills: withLifetimeKills(timeline.kills, pvp.stats) }}
                now={now}
                characterId={info.id}
                wars={wars.spans}
                dodges={dodges}
                killsLoading={
                  fetchHint && {
                    // "queue position 5 · updater offline" alone would not say what is queued.
                    text: fetchHint.text.startsWith("Loading")
                      ? fetchHint.text
                      : `Loading killmails from zKillboard · ${fetchHint.text}`,
                    title: fetchHint.title,
                  }
                }
              />
              {fetchHint?.pollMs && (
                <AutoRefresh key={fetchHint.pollMs} intervalMs={fetchHint.pollMs} maxTries={240} />
              )}
            </CardContent>
          </Card>
        </DossierPanel>
        <DossierPanel value="alts" label="Possible alts">
          <CharacterAltsPanel id={info.id} />
        </DossierPanel>
        <DossierPanel value="activity" label="Activity">
          <ActivityPanel
            data={activity}
            lifetime={pvp.stats}
            scope="character"
            zkill={{ kind: "character", id: info.id }}
            summary={false}
          />
        </DossierPanel>
        <DossierPanel value="pewpew" label="PewPew">
          <PvpPanel view={pvp} characterId={info.id} />
        </DossierPanel>
        <DossierPanel value="network" label="Network">
          <LazyNetworkPanel id={info.id} />
        </DossierPanel>
        <DossierPanel value="history" label="Corporation history">
          <Card className="py-0">
            <CardContent className="px-0">
              <CorpHistoryTable
                history={history}
                now={now}
                pending={Boolean(info.history_stale)}
                names={names}
              />
            </CardContent>
          </Card>
        </DossierPanel>
        <DossierPanel value="changes" label="Changes" className="space-y-4">
          <OwnershipCard data={ownership} now={now} />
          <Card>
            <CardContent>
              <ChangeLog changes={changes} />
            </CardContent>
          </Card>
        </DossierPanel>
      </DossierTabs>
      <p className="text-xs text-muted-foreground">
        Last updated from ESI {fmtRelative(info.last_esi_update, now)} · affiliation checked{" "}
        {fmtRelative(info.last_affiliation_check, now)}
      </p>
    </div>
  );
}
