import {
  corpHopper,
  DODGE_LABEL,
  type DodgeLevel,
  dodgeHint,
  HOPPER_LABEL,
  type HopperLevel,
  hopperHint,
  PVP_LEVEL_LABEL,
  pvpProfile,
} from "@evetrace/analysis";
import { isNpcCorp } from "@evetrace/shared";
import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActivityPanel, ActivitySummary } from "@/components/activity-panel";
import { AltList, LinkedAltList } from "@/components/alt-list";
import { ChangeLog } from "@/components/change-log";
import { CharacterTimeline } from "@/components/charts/character-timeline";
import { CorpHistoryTable } from "@/components/corp-history-table";
import { DossierPanel, DossierTabs } from "@/components/dossier-tabs";
import { EntityHeader } from "@/components/entity/entity-header";
import { EntityLink } from "@/components/entity/entity-link";
import { NetworkPanel } from "@/components/network-panel";
import { OWNERSHIP_LABEL, OwnershipCard } from "@/components/ownership-card";
import { EntityPageSkeleton } from "@/components/page-skeleton";
import { PendingEntity } from "@/components/pending";
import { PvpPanel, pvpSummary } from "@/components/pvp-panel";
import { SecStatus } from "@/components/sec-status";
import { SkillEstimateLine } from "@/components/skill-estimate-line";
import { Stat } from "@/components/stat";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { type ActivityData, getActivity } from "@/lib/data/activity";
import { type AltCandidate, getAltCandidates, getLinkedAlts } from "@/lib/data/alts";
import { type CharacterPage, getCharacterPage } from "@/lib/data/characters";
import {
  requestKillmailBackfill,
  requestRefresh,
  requestSkillEstimate,
  requestZkillStats,
} from "@/lib/data/db";
import { getCharacterNetwork, type Network } from "@/lib/data/network";
import { getOwnership, type Ownership } from "@/lib/data/ownership";
import { getPvpView, type PvpView } from "@/lib/data/pvp";
import { getRefreshStatus } from "@/lib/data/queue";
import { getSkillEstimate, type SkillEstimateView } from "@/lib/data/skills";
import { getCharacterTimeline, type CharacterTimeline as TimelineData } from "@/lib/data/timeline";
import { type CharacterWars, getCharacterWars } from "@/lib/data/wars";
import { fmtDate, fmtDateTime, fmtDuration, fmtIsk, fmtNum, fmtRelative } from "@/lib/format";
import { plausibleId, resolveIdParam } from "@/lib/route-id";
import { pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

const DAY = 86_400;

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

/** Alts one step further along; streamed in, as it reads the candidates' own lists. */
async function LinkedAlts({ id }: { id: number }) {
  return <LinkedAltList mainId={id} linked={await getLinkedAlts(id)} />;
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
  const [timeline, activity, alts, network, ownership, wars, skills, pvp] = await Promise.all([
    getCharacterTimeline(id),
    getActivity("character", id),
    getAltCandidates(id),
    getCharacterNetwork(id),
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
  return (
    <CharacterDetails
      data={data}
      timeline={timeline}
      activity={activity}
      alts={alts}
      network={network}
      ownership={ownership}
      wars={wars}
      skills={skills}
      pvp={pvp}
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
  if (info.birthday && now - info.birthday < 90 * DAY)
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
  alts,
  network,
  ownership,
  wars,
  skills,
  pvp,
}: {
  data: CharacterPage;
  timeline: TimelineData;
  activity: ActivityData;
  alts: AltCandidate[];
  network: Network;
  ownership: Ownership;
  wars: CharacterWars;
  skills: SkillEstimateView;
  pvp: PvpView;
}) {
  const { info, history, changes, totals, secHistory } = data;
  const now = Math.floor(Date.now() / 1000);
  const flags = riskFlags(data, wars, now);
  const pvpLevel = pvpProfile(pvp.stats);
  // zKillboard's lifetime totals beat our own table, which only holds the latest few hundred.
  const lifetime = pvp.stats?.totals;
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
            />
            {info.alliance_id && (
              <EntityLink
                kind="alliance"
                id={info.alliance_id}
                name={info.alli_name}
                ticker={info.alli_ticker}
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
            <SkillEstimateLine view={skills} />
          </>
        }
      />

      <ActivitySummary data={activity} compact lifetime={pvp.stats ? pvpLevel : null} />

      <DossierTabs defaultValue="timeline">
        <TabsList>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="alts">Possible alts ({alts.length})</TabsTrigger>
          <TabsTrigger value="pewpew">PewPew</TabsTrigger>
          <TabsTrigger value="network">Network</TabsTrigger>
          <TabsTrigger value="history">Corporation history ({history.length})</TabsTrigger>
          <TabsTrigger value="changes">Changes ({changes.length + ownership.listings.length})</TabsTrigger>
        </TabsList>
        <DossierPanel value="timeline" label="Timeline">
          <Card>
            <CardContent>
              <CharacterTimeline
                data={timeline}
                now={now}
                characterId={info.id}
                wars={wars.spans}
                dodges={dodges}
              />
            </CardContent>
          </Card>
        </DossierPanel>
        <DossierPanel value="alts" label="Possible alts">
          <AltList mainId={info.id} candidates={alts} />
          {alts.length > 0 && (
            <Suspense fallback={null}>
              <LinkedAlts id={info.id} />
            </Suspense>
          )}
        </DossierPanel>
        <DossierPanel value="activity" label="Activity">
          <ActivityPanel
            data={activity}
            scope="character"
            zkill={{ kind: "character", id: info.id }}
            summary={false}
          />
        </DossierPanel>
        <DossierPanel value="pewpew" label="PewPew">
          <PvpPanel view={pvp} characterId={info.id} />
        </DossierPanel>
        <DossierPanel value="network" label="Network">
          <NetworkPanel data={network} />
        </DossierPanel>
        <DossierPanel value="history" label="Corporation history">
          <Card className="py-0">
            <CardContent className="px-0">
              <CorpHistoryTable history={history} now={now} pending={Boolean(info.history_stale)} />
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
