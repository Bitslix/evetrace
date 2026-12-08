import { INTAKE_MIN_JOINS, type Recruitment, type RecruitmentStatus } from "@evetrace/analysis";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { StatCard } from "@/components/stat";
import { TimeAgo } from "@/components/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { CorporationRecruits } from "@/lib/data/corporations";
import type { CorpForumAds, ForumAd } from "@/lib/data/recruitment";
import { fmtDuration, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";

const STATUS: Record<RecruitmentStatus, { label: string; tone: string; badge: boolean }> = {
  open: {
    label: "Recruiting",
    tone: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
    badge: true,
  },
  advertised: {
    label: "Advertises recruitment",
    tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
    badge: true,
  },
  closed: { label: "Recruitment closed", tone: "bg-red-500/15 text-red-700 dark:text-red-300", badge: true },
  intake: { label: "Taking members", tone: "bg-sky-500/15 text-sky-800 dark:text-sky-300", badge: true },
  quiet: { label: "No recruitment seen", tone: "bg-muted text-muted-foreground", badge: false },
};

type Intake = { joined30: number; joined60: number; joined90: number };

const chars = (n: number) => `${fmtNum(n)} character${n === 1 ? "" : "s"}`;

/** Where the "recruiting" signal came from, in words. */
function source(r: Recruitment): string {
  if (r.stated === "open" && r.forumAd)
    return "The description says the corporation is recruiting and it has a live forum advert";
  if (r.stated === "open") return "The description says the corporation is recruiting";
  return "The corporation has a live recruitment advert on the EVE forums";
}

function explain(r: Recruitment, intake: Intake): string {
  switch (r.status) {
    case "open":
      return `${source(r)}, and ${chars(intake.joined90)} joined in the last 90 days.`;
    case "advertised":
      return `${source(r)}, but nobody has joined in the last 90 days.`;
    case "closed":
      return "The description says recruitment is closed or by invitation only.";
    case "intake":
      return `There is no recruitment text or forum advert, but ${chars(intake.joined60)} joined in the last 60 days.`;
    case "quiet":
      return intake.joined60 === 0
        ? "There is no recruitment text or forum advert, and nobody has joined in the last 60 days."
        : `There is no recruitment text or forum advert, and only ${chars(intake.joined60)} joined in the last 60 days. That is too few to call it open recruitment (we look for ${INTAKE_MIN_JOINS} or more).`;
  }
}

const forumUrl = (ad: ForumAd) => `https://forums.eveonline.com/t/${ad.slug}/${ad.topicId}`;

function ForumAdsCard({ forumAds }: { forumAds: CorpForumAds }) {
  return (
    <Card className="py-0">
      <CardHeader className="pt-6">
        <CardTitle className="text-base">Forum adverts</CardTitle>
        <CardDescription>
          Threads on the EVE forums' recruitment boards with a post in the last six months, posted by a member
          or naming the corporation
          {forumAds.syncedAt ? (
            <>
              {" "}
              · checked <TimeAgo ts={forumAds.syncedAt} />
            </>
          ) : null}
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="px-0">
        {forumAds.ads.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">
            {forumAds.syncedAt ? "No adverts found." : "The forum has not been checked yet."}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Thread</TableHead>
                <TableHead className="hidden md:table-cell">Posted by</TableHead>
                <TableHead className="pr-6 text-right">Last post</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {forumAds.ads.map((ad) => (
                <TableRow key={ad.topicId}>
                  <TableCell className="max-w-[36rem] pl-6">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <a
                        href={forumUrl(ad)}
                        target="_blank"
                        rel="noopener noreferrer nofollow ugc"
                        className="min-w-0 truncate hover:text-primary"
                        title={ad.title}
                      >
                        {ad.title}
                      </a>
                      {ad.scope === "alliance" && (
                        <Badge variant="outline" className="shrink-0">
                          Alliance
                        </Badge>
                      )}
                      {ad.closed ? (
                        <Badge variant="outline" className="shrink-0">
                          Closed
                        </Badge>
                      ) : !ad.active ? (
                        <Badge variant="outline" className="shrink-0 text-muted-foreground">
                          Stale
                        </Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="hidden max-w-56 md:table-cell">
                    {ad.authorId ? (
                      <EntityLink kind="character" id={ad.authorId} name={ad.authorName} />
                    ) : (
                      <span className="text-muted-foreground">{ad.authorName}</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-6 text-right whitespace-nowrap">
                    <TimeAgo ts={ad.lastPostedAt ?? ad.createdAt} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

/** Header badge; nothing for a corporation that shows no sign either way. */
export function RecruitmentBadge({ recruitment }: { recruitment: Recruitment }) {
  const s = STATUS[recruitment.status];
  if (!s.badge) return null;
  return (
    <Badge variant="outline" className={s.tone} title={recruitment.evidence ?? undefined}>
      {s.label}
    </Badge>
  );
}

export function RecruitmentPanel({
  recruitment: r,
  intake,
  recruits,
  forumAds,
  members,
}: {
  recruitment: Recruitment;
  intake: Intake;
  recruits: CorporationRecruits;
  forumAds: CorpForumAds;
  members: number | null;
}) {
  const s = STATUS[r.status];
  const chips: [string, string[]][] = [
    ["Focus", r.focus],
    ["Time zones", r.timezones],
    ["Languages", r.languages],
    ["Minimum skill points", r.minSpMillions === null ? [] : [`${fmtNum(r.minSpMillions)}m SP`]],
  ];
  const profile = chips.filter(([, v]) => v.length > 0);
  const recruiters = r.links.filter((l) => l.kind === "character");
  const channels = r.links.filter((l) => l.kind === "channel");
  const discord = r.links.filter((l) => l.kind === "discord");

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardDescription>Recruitment status</CardDescription>
            <CardTitle className="flex flex-wrap items-center gap-3 text-2xl">
              <span className={cn("rounded-md px-2.5 py-1", s.tone)}>{s.label}</span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p>{explain(r, intake)}</p>
            {r.evidence && (
              <blockquote className="rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-line text-muted-foreground">
                “{r.evidence}”
              </blockquote>
            )}
            <p className="text-sm text-muted-foreground">
              EVE's in-game recruitment adverts are not available through ESI. This status is read from the
              corporation description, adverts on the EVE forums and the joins we have seen, so it can lag
              behind the advert in game.
            </p>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
          <StatCard label="Joined in 60 days" value={fmtNum(intake.joined60)} />
          <StatCard
            label="Fresh characters"
            value={
              intake.joined90 > 0
                ? `${fmtNum(recruits.freshJoins90)} of ${fmtNum(intake.joined90)}`
                : fmtNum(recruits.freshJoins90)
            }
            hint="Joined in 90 days at most 30 days after creation"
          />
        </div>
      </div>

      {(profile.length > 0 || r.links.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {profile.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">What they say they are</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3">
                  {profile.map(([label, values]) => (
                    <div key={label} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <dt className="w-44 shrink-0 text-sm text-muted-foreground">{label}</dt>
                      <dd className="flex flex-wrap gap-1.5">
                        {values.map((v) => (
                          <Badge key={v} variant="secondary">
                            {v}
                          </Badge>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          )}
          {r.links.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">How to apply</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="space-y-3">
                  {recruiters.length > 0 && (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <dt className="w-44 shrink-0 text-sm text-muted-foreground">Contacts</dt>
                      <dd className="flex flex-wrap gap-x-4 gap-y-1">
                        {recruiters.map((l) => (
                          <EntityLink key={l.target} kind="character" id={Number(l.target)} name={l.label} />
                        ))}
                      </dd>
                    </div>
                  )}
                  {channels.length > 0 && (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <dt className="w-44 shrink-0 text-sm text-muted-foreground">In-game channels</dt>
                      <dd className="flex flex-wrap gap-1.5">
                        {channels.map((l) => (
                          <Badge key={l.label} variant="secondary">
                            {l.label}
                          </Badge>
                        ))}
                      </dd>
                    </div>
                  )}
                  {discord.length > 0 && (
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <dt className="w-44 shrink-0 text-sm text-muted-foreground">Discord</dt>
                      <dd className="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
                        {discord.map((l) => (
                          <a
                            key={l.target}
                            href={l.target}
                            target="_blank"
                            rel="noopener noreferrer nofollow ugc"
                            className="truncate hover:text-primary"
                          >
                            {l.label}
                          </a>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <ForumAdsCard forumAds={forumAds} />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recruitment text</CardTitle>
          <CardDescription>
            The parts of the corporation description about joining, quoted as written.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {r.excerpt.length === 0 ? (
            <p className="text-sm text-muted-foreground">The description says nothing about recruitment.</p>
          ) : (
            <div className="max-w-[75ch] space-y-3 break-words whitespace-pre-line">
              {r.excerpt.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="py-0">
        <CardHeader className="pt-6">
          <CardTitle className="text-base">Latest recruits</CardTitle>
          <CardDescription>
            The newest joins we have seen{members !== null ? ` · ${fmtNum(members)} members now` : ""}.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Joined</TableHead>
                <TableHead>Character</TableHead>
                <TableHead className="hidden md:table-cell">Age at join</TableHead>
                <TableHead className="hidden md:table-cell">Sec</TableHead>
                <TableHead className="pr-6">Came from</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recruits.latest.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                    No joins seen yet.
                  </TableCell>
                </TableRow>
              )}
              {recruits.latest.map((j) => (
                <TableRow key={`${j.character_id}:${j.start_date}`}>
                  <TableCell className="pl-6 whitespace-nowrap">
                    <TimeAgo ts={j.start_date} />
                  </TableCell>
                  <TableCell className="max-w-64">
                    <EntityLink kind="character" id={j.character_id} name={j.character_name} />
                  </TableCell>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
                    {j.birthday ? fmtDuration(Math.max(0, j.start_date - j.birthday)) : "–"}
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <SecStatus value={j.security_status} />
                  </TableCell>
                  <TableCell className="max-w-64 pr-6">
                    {j.prev_corporation_id ? (
                      <span className="inline-flex min-w-0 items-center gap-2">
                        <EntityLink
                          kind="corporation"
                          id={j.prev_corporation_id}
                          name={j.prev_corp_name}
                          ticker={j.prev_corp_ticker}
                        />
                        {j.prev_corp_is_npc ? (
                          <Badge variant="outline" className="shrink-0">
                            NPC
                          </Badge>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">first corporation</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
