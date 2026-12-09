import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AllianceCorpTable as CorpTable } from "@/components/alliance-corp-table";
import { ChangeLog } from "@/components/change-log";
import { MembershipChart } from "@/components/charts/membership-chart";
import { DossierPanel, DossierTabs } from "@/components/dossier-tabs";
import { EntityHeader } from "@/components/entity/entity-header";
import { EntityLink } from "@/components/entity/entity-link";
import { LazyActivityPanel } from "@/components/lazy-activity-panel";
import { EntityPageSkeleton } from "@/components/page-skeleton";
import { PendingEntity } from "@/components/pending";
import { SecStatus } from "@/components/sec-status";
import { Delta, Stat } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { type AlliancePage, getAllianceCorps, getAlliancePage, type MemberCorp } from "@/lib/data/alliances";
import { requestKillmailBackfill, requestRefresh } from "@/lib/data/db";
import { getAllianceMembership, type MembershipData } from "@/lib/data/membership";
import { getRefreshStatus } from "@/lib/data/queue";
import { fmtDate, fmtDateTime, fmtNum, fmtRelative } from "@/lib/format";
import { plausibleId, resolveIdParam } from "@/lib/route-id";
import { pageMetadata, SITE_DESCRIPTION } from "@/lib/seo";

export async function generateMetadata({ params }: PageProps<"/alliance/[id]">): Promise<Metadata> {
  const { id } = await params;
  if (!/^\d+$/.test(id)) return { title: "Alliance" };
  const data = await getAlliancePage(Number(id));
  const info = data?.info;
  const path = `/alliance/${id}`;
  if (!info)
    return pageMetadata({ title: `Alliance ${id}`, description: SITE_DESCRIPTION, path, noindex: true });
  const title = info.name ? (info.ticker ? `${info.name} <${info.ticker}>` : info.name) : `Alliance ${id}`;
  const facts = [
    `${fmtNum(info.member_count)} members in ${fmtNum(info.corp_count)} corporations`,
    info.executor_name && `executor ${info.executor_name}`,
    info.date_founded && `founded ${fmtDate(info.date_founded)}`,
  ].filter(Boolean);
  return pageMetadata({
    title,
    path,
    description: `${title}${info.is_closed ? " (closed)" : ""}: ${facts.join(", ")}. Member corporations, joins and leaves, activity.`,
  });
}

export default function Page({ params }: PageProps<"/alliance/[id]">) {
  return (
    <Suspense fallback={<EntityPageSkeleton />}>
      <AllianceView params={params} />
    </Suspense>
  );
}

async function AllianceView({ params }: { params: PageProps<"/alliance/[id]">["params"] }) {
  const raw = (await params).id;
  // Sync SQLite reads, job inserts and Date.now() below must stay out of the static shell.
  await io();
  const id = resolveIdParam("alliance", raw);
  const data = await getAlliancePage(id);
  if (!data) {
    if (!plausibleId("alliance", id)) notFound();
    requestRefresh("alliance", id);
    return <PendingEntity kind="alliance" id={id} status={getRefreshStatus("alliance", id)} />;
  }
  if (data.info.last_esi_update === null) requestRefresh("alliance", id);
  requestKillmailBackfill("alliance", id);
  // Only the first page of current corporations: the rest, and the other lists, load in the browser.
  const [membershipAll, membershipYear, corps] = await Promise.all([
    getAllianceMembership(id, null),
    getAllianceMembership(id, 1),
    getAllianceCorps(id, "current", 1),
  ]);
  return (
    <AllianceDetails data={data} membership={{ all: membershipAll, year: membershipYear }} corps={corps} />
  );
}

function AllianceDetails({
  data,
  membership,
  corps,
}: {
  data: AlliancePage;
  membership: { all: MembershipData; year: MembershipData };
  /** First page of the current member corporations, largest first. */
  corps: MemberCorp[];
}) {
  const { info, counts, changes } = data;
  const now = Math.floor(Date.now() / 1000);
  const largest = corps[0];

  return (
    <div className="space-y-6">
      <EntityHeader
        kind="alliance"
        id={info.id}
        updating={info.last_esi_update === null ? getRefreshStatus("alliance", info.id) : null}
        title={info.name ?? `#${info.id}`}
        ticker={info.ticker}
        subtitle={
          <>
            <span className="text-muted-foreground">Executor</span>
            <EntityLink kind="corporation" id={info.executor_corp_id} name={info.executor_name} />
          </>
        }
        badges={
          <>
            {info.is_closed || info.corp_count === 0 ? (
              <Badge variant="outline" className="bg-red-500/15 text-red-700 dark:text-red-300">
                Closed / empty
              </Badge>
            ) : null}
            {info.faction_name && <Badge variant="outline">{info.faction_name}</Badge>}
            {info.date_founded && now - info.date_founded < 90 * 86_400 && (
              <Badge variant="outline" className="bg-amber-500/15 text-amber-800 dark:text-amber-300">
                New alliance
              </Badge>
            )}
          </>
        }
        stats={
          <>
            <Stat label="Members">{fmtNum(info.member_count)}</Stat>
            <Stat label="Corporations">{fmtNum(info.corp_count)}</Stat>
            <Stat label="Δ 7d / 30d">
              <Delta value={info.delta_7d} /> / <Delta value={info.delta_30d} />
            </Stat>
            <Stat label="Founded">
              <span title={fmtDateTime(info.date_founded)}>{fmtDate(info.date_founded)}</span>
            </Stat>
            <Stat label="Avg sec">
              <SecStatus value={info.avg_sec_status} />
            </Stat>
            <Stat label="Largest corp">
              {largest ? (
                <EntityLink kind="corporation" id={largest.id} name={largest.name} size={16} />
              ) : (
                "–"
              )}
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
          <TabsTrigger value="corps">Corporations ({fmtNum(counts.current)})</TabsTrigger>
          <TabsTrigger value="joined">Joined ({fmtNum(counts.joined)})</TabsTrigger>
          <TabsTrigger value="departed">Departed ({fmtNum(counts.departed)})</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="changes">Changes ({changes.length})</TabsTrigger>
        </TabsList>
        <DossierPanel value="overview" label="Overview">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Member corporations over time</CardTitle>
              <CardDescription>From the alliance history of every known corporation.</CardDescription>
            </CardHeader>
            <CardContent>
              <MembershipChart all={membership.all} year={membership.year} unit="corporations" />
            </CardContent>
          </Card>
        </DossierPanel>
        <DossierPanel value="activity" label="Activity">
          <LazyActivityPanel kind="alliance" id={info.id} />
        </DossierPanel>
        <DossierPanel value="corps" label="Corporations">
          <CorpTable
            allianceId={info.id}
            list="current"
            count={counts.current}
            initialRows={corps}
            now={now}
            total={info.member_count}
          />
        </DossierPanel>
        <DossierPanel value="joined" label="Joined">
          <CorpTable allianceId={info.id} list="joined" count={counts.joined} now={now} />
        </DossierPanel>
        <DossierPanel value="departed" label="Departed">
          <CorpTable allianceId={info.id} list="departed" count={counts.departed} now={now} />
        </DossierPanel>
        <DossierPanel value="changes" label="Changes">
          <Card>
            <CardContent>
              <ChangeLog changes={changes} />
            </CardContent>
          </Card>
        </DossierPanel>
      </DossierTabs>
      <p className="text-xs text-muted-foreground">
        Creator <EntityLink kind="character" id={info.creator_id} name={info.creator_name} image={false} /> of{" "}
        <EntityLink
          kind="corporation"
          id={info.creator_corp_id}
          name={info.creator_corp_name}
          image={false}
        />{" "}
        · Last updated from ESI {fmtRelative(info.last_esi_update, now)}
      </p>
    </div>
  );
}
