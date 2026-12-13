import { assessRecruitment, plainDescription } from "@evetrace/analysis";
import { CircleHelpIcon } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ChangeLog } from "@/components/change-log";
import { FlowSankey } from "@/components/charts/flow-sankey";
import { MembershipChart } from "@/components/charts/membership-chart";
import { CorpAltClusters } from "@/components/corp-alt-clusters";
import { CorpEventsFeed } from "@/components/corp-events-feed";
import { CorpWarsPanel, WarBadge, warTabLabel } from "@/components/corp-wars";
import { DossierPanel, DossierTabs } from "@/components/dossier-tabs";
import { EntityHeader } from "@/components/entity/entity-header";
import { EntityLink } from "@/components/entity/entity-link";
import { LazyActivityPanel } from "@/components/lazy-activity-panel";
import { MemberList } from "@/components/member-list";
import { EntityPageSkeleton } from "@/components/page-skeleton";
import { PendingEntity } from "@/components/pending";
import { RecruitmentBadge, RecruitmentPanel } from "@/components/recruitment";
import { SecStatus } from "@/components/sec-status";
import { Delta, Stat, StatCard } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  type CorporationPage,
  type CorporationRecruits,
  getCorporationPage,
  getCorporationRecruits,
  type MemberListKind,
} from "@/lib/data/corporations";
import { requestKillmailBackfill, requestRefresh } from "@/lib/data/db";
import {
  type CorpTimelineEvent,
  type FlowData,
  getCorporationEvents,
  getCorporationFlows,
  getCorporationMembership,
  type MembershipData,
} from "@/lib/data/membership";
import { getRefreshStatus } from "@/lib/data/queue";
import { type CorpForumAds, getCorpForumAds } from "@/lib/data/recruitment";
import { type CorpWars, getCorpWars } from "@/lib/data/wars";
import { fmtDate, fmtDateTime, fmtDuration, fmtNum, fmtRelative } from "@/lib/format";
import { plausibleId, resolveIdParam } from "@/lib/route-id";
import { pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/corporation/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return { title: "Corporation" };
  const data = await getCorporationPage(Number(id));
  const info = data?.info;
  const path = `/corporation/${id}`;
  if (!info)
    return pageMetadata({ title: `Corporation ${id}`, description: SITE_DESCRIPTION, path, noindex: true });
  const title = info.name ? (info.ticker ? `${info.name} [${info.ticker}]` : info.name) : `Corporation ${id}`;
  const members = info.member_count_esi ?? info.member_count_tracked;
  const facts = [
    `${fmtNum(members)} member${members === 1 ? "" : "s"}`,
    info.is_npc ? "NPC corporation" : (info.alli_name ?? "no alliance"),
    info.ceo_name && !info.is_npc && `CEO ${info.ceo_name}`,
    info.date_founded && `founded ${fmtDate(info.date_founded)}`,
  ].filter(Boolean);
  return pageMetadata({
    title,
    path,
    description: `${title}${info.is_closed ? " (closed)" : ""}: ${facts.join(", ")}. Members, joins and leaves, activity and alt clusters.`,
  });
}

export default function Page({ params }: PageProps<"/corporation/[id]">) {
  return (
    <Suspense fallback={<EntityPageSkeleton />}>
      <CorporationView params={params} />
    </Suspense>
  );
}

async function CorporationView({ params }: { params: PageProps<"/corporation/[id]">["params"] }) {
  const raw = (await params).id;
  // Sync SQLite reads, job inserts and Date.now() below must stay out of the static shell.
  await io();
  const id = resolveIdParam("corporation", raw);
  const data = await getCorporationPage(id);
  if (!data) {
    if (!plausibleId("corporation", id)) notFound();
    requestRefresh("corporation", id);
    return <PendingEntity kind="corporation" id={id} status={getRefreshStatus("corporation", id)} />;
  }
  if (data.info.last_esi_update === null) requestRefresh("corporation", id);
  requestKillmailBackfill("corporation", id);
  // NPC corps have tens of thousands of "current" members – only show the history-based lists there.
  const lists: MemberListKind[] = data.info.is_npc
    ? ["joined", "departed"]
    : ["current", "joined", "departed"];
  const { info } = data;
  const [membershipYear, flowsYear, events, recruits, wars, forumAds] = await Promise.all([
    getCorporationMembership(id, 1),
    getCorporationFlows(id, 365),
    getCorporationEvents(id),
    getCorporationRecruits(id),
    getCorpWars(id),
    getCorpForumAds(
      { id, name: info.name, ticker: info.ticker },
      info.alliance_id ? { id: info.alliance_id, name: info.alli_name, ticker: info.alli_ticker } : null,
    ),
  ]);
  return (
    <CorporationDetails
      data={data}
      lists={lists}
      insights={{
        membershipYear,
        flowsYear,
        events,
        recruits,
        wars,
        forumAds,
      }}
    />
  );
}

interface Insights {
  membershipYear: MembershipData;
  flowsYear: FlowData;
  events: CorpTimelineEvent[];
  recruits: CorporationRecruits;
  wars: CorpWars;
  forumAds: CorpForumAds;
}

function CorporationDetails({
  data,
  lists,
  insights,
}: {
  data: CorporationPage;
  lists: MemberListKind[];
  insights: Insights;
}) {
  const { info, allianceHistory, changes, flow, counts } = data;
  const now = Math.floor(Date.now() / 1000);
  const members = info.member_count_esi ?? info.member_count_tracked;
  // NPC and closed corporations have nothing to recruit for.
  const recruiting = !info.is_npc && !info.is_closed;
  const recruitment = assessRecruitment(info.description, {
    joined30: flow.joined30,
    joined60: flow.joined60,
    joined90: flow.joined90,
    forumAd: insights.forumAds.active,
    freshJoins90: insights.recruits.freshJoins90,
  });

  return (
    <div className="space-y-6">
      <EntityHeader
        kind="corporation"
        id={info.id}
        updating={info.last_esi_update === null ? getRefreshStatus("corporation", info.id) : null}
        title={info.name ?? `#${info.id}`}
        ticker={info.ticker}
        subtitle={
          <>
            {info.alliance_id ? (
              <EntityLink
                kind="alliance"
                id={info.alliance_id}
                name={info.alli_name}
                ticker={info.alli_ticker}
              />
            ) : (
              <span className="text-muted-foreground">No alliance</span>
            )}
            {info.url && /^https?:\/\//.test(info.url) && (
              <a
                href={info.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="truncate text-muted-foreground hover:text-primary"
              >
                {info.url.replace(/^https?:\/\//, "")}
              </a>
            )}
          </>
        }
        badges={
          <>
            {info.is_npc ? <Badge variant="secondary">NPC corporation</Badge> : null}
            <WarBadge wars={insights.wars} />
            {recruiting && <RecruitmentBadge recruitment={recruitment} />}
            {info.is_closed ? (
              <Badge variant="outline" className="bg-red-500/15 text-red-700 dark:text-red-300">
                Closed
              </Badge>
            ) : null}
            {info.war_eligible ? <Badge variant="outline">War eligible</Badge> : null}
            {info.faction_name && <Badge variant="outline">{info.faction_name}</Badge>}
            {!info.is_npc && info.date_founded && now - info.date_founded < 90 * 86_400 && (
              <Badge variant="outline" className="bg-amber-500/15 text-amber-800 dark:text-amber-300">
                New corporation
              </Badge>
            )}
          </>
        }
        stats={
          <>
            <Stat label="Members">
              {fmtNum(members)}
              {/* NPC corps are never counted (millions of members), so "0 tracked" would mislead. */}
              {!info.is_npc &&
                info.member_count_esi !== null &&
                info.member_count_tracked !== info.member_count_esi && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        className="ml-1 inline-flex cursor-help items-center gap-1 text-xs text-muted-foreground"
                        data-ui="tracked-members"
                      >
                        ({fmtNum(info.member_count_tracked)} tracked)
                        <CircleHelpIcon className="size-3" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-72">
                      Members already known to EVETrace. EVE only gives the total, not the names; we find the
                      others through killmails and page visits.
                    </TooltipContent>
                  </Tooltip>
                )}
            </Stat>
            <Stat label="Δ 7d / 30d">
              <Delta value={info.delta_7d} /> / <Delta value={info.delta_30d} />
            </Stat>
            <Stat label="Joined / left 30d">
              <span className="text-emerald-700 dark:text-emerald-400">{fmtNum(flow.joined30)}</span> /{" "}
              <span className="text-red-700 dark:text-red-400">{fmtNum(flow.left30)}</span>
            </Stat>
            <Stat label="CEO">
              <EntityLink kind="character" id={info.ceo_id} name={info.ceo_name} size={16} />
            </Stat>
            <Stat label="Founded">
              <span title={fmtDateTime(info.date_founded)}>{fmtDate(info.date_founded)}</span>
            </Stat>
            <Stat label="Tax · avg sec">
              {info.tax_rate !== null ? `${(info.tax_rate * 100).toFixed(1)}%` : "–"} ·{" "}
              <SecStatus value={info.avg_sec_status} />
            </Stat>
            <Stat label="Last activity">
              {info.last_activity ? (
                <TimeAgo ts={info.last_activity} />
              ) : (
                <span className="text-muted-foreground">no killmails seen</span>
              )}
            </Stat>
          </>
        }
      />

      <DossierTabs defaultValue="overview">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="members">Members</TabsTrigger>
          {recruiting && <TabsTrigger value="recruitment">Recruitment</TabsTrigger>}
          <TabsTrigger value="activity">Activity</TabsTrigger>
          {!info.is_npc && <TabsTrigger value="alts">Alt clusters</TabsTrigger>}
          <TabsTrigger value="flows">Flows</TabsTrigger>
          {!info.is_npc && <TabsTrigger value="wars">{warTabLabel(insights.wars)}</TabsTrigger>}
          <TabsTrigger value="timeline">Timeline ({insights.events.length})</TabsTrigger>
          <TabsTrigger value="changes">Changes ({changes.length})</TabsTrigger>
          <TabsTrigger value="about">About</TabsTrigger>
        </TabsList>
        <DossierPanel value="overview" label="Overview" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Membership over time</CardTitle>
              <CardDescription>
                Reconstructed from the employment histories of {fmtNum(counts.joined)} known characters. The
                official count is recorded daily from now on.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <MembershipChart
                allUrl={`/api/v2/corporation/${info.id}/membership`}
                year={insights.membershipYear}
                wars={insights.wars.periods.map((p) => ({
                  start: p.start,
                  end: p.end,
                  ongoing: p.ongoing,
                  wars: p.warIds.length,
                }))}
              />
            </CardContent>
          </Card>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Median age when joining"
              value={
                insights.flowsYear.medianJoinAgeDays === null
                  ? "–"
                  : fmtDuration(insights.flowsYear.medianJoinAgeDays * 86_400)
              }
              hint="Characters that joined in the last 12 months"
            />
            <StatCard
              label="Joined straight from NPC corps"
              value={
                insights.flowsYear.fromNpcShare === null
                  ? "–"
                  : `${Math.round(insights.flowsYear.fromNpcShare * 100)}%`
              }
              hint="New players, returning players or fresh alts"
            />
            <StatCard label="Joins (12 months)" value={fmtNum(insights.flowsYear.joined)} />
            <StatCard
              label="Mass movements"
              value={fmtNum(
                insights.events.filter((e) => e.type === "mass_exodus" || e.type === "mass_join").length,
              )}
              hint="≥5 members to/from the same corp within 3 days"
            />
          </div>
        </DossierPanel>
        {!info.is_npc && (
          <DossierPanel value="alts" label="Alt clusters">
            <CorpAltClusters corpId={info.id} />
          </DossierPanel>
        )}
        <DossierPanel value="flows" label="Flows">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Where members come from and where they go</CardTitle>
              <CardDescription>
                Previous corporation of everyone who joined, next corporation of everyone who left.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FlowSankey year={insights.flowsYear} corpId={info.id} centerName={info.name ?? "This corp"} />
            </CardContent>
          </Card>
        </DossierPanel>
        {!info.is_npc && (
          <DossierPanel value="wars" label="Wars">
            <CorpWarsPanel wars={insights.wars} now={now} />
          </DossierPanel>
        )}
        <DossierPanel value="timeline" label="Timeline" className="grid gap-4 xl:grid-cols-5">
          <Card className="xl:col-span-3">
            <CardHeader>
              <CardTitle className="text-base">Events</CardTitle>
              <CardDescription>Alliance moves, mass joins/exoduses, CEO and name changes.</CardDescription>
            </CardHeader>
            <CardContent>
              <CorpEventsFeed events={insights.events} />
            </CardContent>
          </Card>
          <div className="space-y-2 xl:col-span-2">
            <h3 className="text-sm font-medium">Alliance history ({allianceHistory.length})</h3>
            <Card className="py-0">
              <CardContent className="px-0">
                {allianceHistory.length === 0 ? (
                  <div className="py-12 text-center text-sm text-muted-foreground">
                    Never member of an alliance.
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-4">Alliance</TableHead>
                        <TableHead>Joined</TableHead>
                        <TableHead>Left</TableHead>
                        <TableHead className="pr-4 text-right">Duration</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {allianceHistory.map((a) => (
                        <TableRow
                          key={`${a.alliance_id}-${a.start_date}`}
                          className={a.end_date ? undefined : "bg-primary/5"}
                        >
                          <TableCell className="pl-4">
                            {a.alliance_id ? (
                              <EntityLink
                                kind="alliance"
                                id={a.alliance_id}
                                name={a.name}
                                ticker={a.ticker}
                              />
                            ) : (
                              <span className="text-muted-foreground italic">no alliance</span>
                            )}
                          </TableCell>
                          <TableCell className="text-xs tabular-nums">{fmtDate(a.start_date)}</TableCell>
                          <TableCell className="text-xs tabular-nums">
                            {a.end_date ? fmtDate(a.end_date) : <span className="text-primary">current</span>}
                          </TableCell>
                          <TableCell className="pr-4 text-right text-xs tabular-nums">
                            {fmtDuration((a.end_date ?? now) - a.start_date)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        </DossierPanel>
        <DossierPanel value="activity" label="Activity">
          <LazyActivityPanel kind="corporation" id={info.id} />
        </DossierPanel>
        <DossierPanel value="members" label="Members">
          <Card className="py-0">
            <CardContent className="px-0">
              <MemberList corpId={info.id} lists={lists} initialList={lists[0]} counts={counts} />
            </CardContent>
          </Card>
        </DossierPanel>
        {recruiting && (
          <DossierPanel value="recruitment" label="Recruitment">
            <RecruitmentPanel
              recruitment={recruitment}
              intake={flow}
              recruits={insights.recruits}
              forumAds={insights.forumAds}
              members={members}
            />
          </DossierPanel>
        )}
        <DossierPanel value="changes" label="Changes">
          <Card>
            <CardContent>
              <ChangeLog changes={changes} />
            </CardContent>
          </Card>
        </DossierPanel>
        <DossierPanel value="about" label="About">
          <Card>
            <CardContent className="space-y-4 text-sm">
              <div className="grid gap-4 sm:grid-cols-3">
                <Stat label="Creator">
                  <EntityLink kind="character" id={info.creator_id} name={info.creator_name} size={16} />
                </Stat>
                <Stat label="Activity score">{fmtNum(info.activity)}</Stat>
                <Stat label="Joined / left 90d">
                  {fmtNum(flow.joined90)} / {fmtNum(flow.left90)}
                </Stat>
              </div>
              <p className="whitespace-pre-line break-words text-muted-foreground">
                {plainDescription(info.description) || "No description."}
              </p>
            </CardContent>
          </Card>
        </DossierPanel>
      </DossierTabs>
      <p className="text-xs text-muted-foreground">
        Last updated from ESI {fmtRelative(info.last_esi_update, now)}
      </p>
    </div>
  );
}
