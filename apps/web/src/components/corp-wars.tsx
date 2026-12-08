import { EntityLink } from "@/components/entity/entity-link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CorpWar, CorpWars } from "@/lib/data/wars";
import { fmtDate, fmtDateTime, fmtIsk, fmtNum, fmtRelative } from "@/lib/format";

const SIDE: Record<CorpWar["side"], string> = {
  aggressor: "Attacking",
  defender: "Defending",
  ally: "Ally of the defender",
};

const RED = "bg-red-500/15 text-red-700 dark:text-red-300";

/** Header badge: how many wars are running (or about to start) right now. */
export function WarBadge({ wars }: { wars: CorpWars }) {
  if (wars.active.length === 0) return null;
  const enemies = [...new Set(wars.active.flatMap((w) => w.enemies.map((e) => e.name ?? `#${e.id}`)))];
  return (
    <Badge
      variant="outline"
      className={RED}
      title={`At war with ${enemies.slice(0, 8).join(", ")}${enemies.length > 8 ? ` and ${enemies.length - 8} more` : ""}`}
    >
      <a href="#wars" className="hover:underline">
        At war{wars.active.length > 1 ? ` (${wars.active.length})` : ""}
      </a>
    </Badge>
  );
}

function status(w: CorpWar, now: number): string {
  if (w.leftAt) return `until it left, ${fmtDate(w.leftAt)}`;
  if (w.started && w.started > now) return `starts ${fmtRelative(w.started, now)}`;
  if (w.finished && w.finished > now)
    return `${w.retracted ? "retracted, " : ""}ends ${fmtRelative(w.finished, now)}`;
  if (w.finished) return `ended ${fmtDate(w.finished)}`;
  return `since ${fmtDate(w.started ?? w.declared)}`;
}

function WarRow({ w, now }: { w: CorpWar; now: number }) {
  return (
    <li className="grid gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_auto]">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm text-muted-foreground">{SIDE[w.side]}</span>
        {w.enemies.slice(0, 3).map((e) => (
          <EntityLink
            key={e.id}
            kind={e.type}
            id={e.id}
            name={e.name}
            ticker={e.ticker}
            size={18}
            className="font-medium"
          />
        ))}
        {w.enemies.length > 3 && (
          <span className="text-sm text-muted-foreground">+{w.enemies.length - 3} more</span>
        )}
        {w.mutual && <Badge variant="outline">Mutual</Badge>}
      </div>
      <div
        className="text-sm text-muted-foreground"
        title={`Declared ${fmtDateTime(w.declared)}${
          w.leftAt ? ". The corporation left the alliance while this war was still running." : ""
        }`}
      >
        {status(w, now)}
        {w.via.type === "alliance" && <> · through {w.via.ticker ? `<${w.via.ticker}>` : w.via.name}</>}
      </div>
      <div className="text-sm tabular-nums sm:text-right" title="Ships destroyed / lost by this side">
        <span className="text-emerald-700 dark:text-emerald-400">{fmtNum(w.kills)}</span>
        {" / "}
        <span className="text-red-700 dark:text-red-400">{fmtNum(w.losses)}</span>
        <span className="ml-2 text-muted-foreground">
          {fmtIsk(w.iskDestroyed)} / {fmtIsk(w.iskLost)} ISK
        </span>
      </div>
    </li>
  );
}

function WarList({ wars, now }: { wars: CorpWar[]; now: number }) {
  return (
    <ul className="divide-y">
      {wars.map((w) => (
        <WarRow key={w.id} w={w} now={now} />
      ))}
    </ul>
  );
}

/** Days with a war running in the last year, from the merged war periods. */
function daysAtWar(wars: CorpWars, now: number): number {
  const from = now - 365 * 86400;
  let secs = 0;
  for (const p of wars.periods) {
    const end = p.end ?? now;
    if (end > from) secs += end - Math.max(p.start, from);
  }
  return Math.round(secs / 86400);
}

/** Tab label count: running wars, or nothing when the corp is at peace. */
export function warTabLabel(wars: CorpWars): string {
  return wars.active.length > 0 ? `Wars (${wars.active.length})` : "Wars";
}

/** The wars tab: what is running now, a short war record, and the wars that ended before. */
export function CorpWarsPanel({ wars, now }: { wars: CorpWars; now: number }) {
  const { total, own, alliance } = wars.record;
  const days = daysAtWar(wars, now);
  const source = `Wars declared by or on this corporation, and wars of the alliances it was in while it was a member, from ESI${
    wars.syncedAt ? ` (checked ${fmtRelative(wars.syncedAt, now)})` : " (not synced yet)"
  }. Kills and losses count the whole side.`;
  const since = wars.recordSince ? `Wars declared since ${fmtDate(wars.recordSince)}` : "Wars read from ESI";
  return (
    <div className="space-y-4" data-ui="corp-wars">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {wars.active.length > 0
              ? `At war · ${wars.active.length} ${wars.active.length === 1 ? "war" : "wars"}`
              : "No war right now"}
          </CardTitle>
          <CardDescription>{source}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-md border px-3 py-2">
              <dt className="text-xs text-muted-foreground">Running</dt>
              <dd className="text-lg font-medium tabular-nums">{fmtNum(wars.active.length)}</dd>
            </div>
            <div className="rounded-md border px-3 py-2" title={`${since}; older wars are not on record.`}>
              <dt className="text-xs text-muted-foreground">Wars on record</dt>
              <dd className="text-lg font-medium tabular-nums">{fmtNum(total)}</dd>
              {total > 0 && (
                <dd className="text-xs text-muted-foreground tabular-nums">
                  {fmtNum(own)} own · {fmtNum(alliance)} through alliances
                </dd>
              )}
            </div>
            <div className="rounded-md border px-3 py-2" title="Own and alliance wars while a member">
              <dt className="text-xs text-muted-foreground">Days at war, last 12 months</dt>
              <dd className="text-lg font-medium tabular-nums">{fmtNum(days)}</dd>
            </div>
          </dl>
          {wars.active.length > 0 ? (
            <WarList wars={wars.active} now={now} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Neither the corporation nor its alliance has a running war.
            </p>
          )}
        </CardContent>
      </Card>
      {wars.past.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Past wars</CardTitle>
            <CardDescription>
              {wars.past.length === 1
                ? "The last finished war"
                : `The last ${fmtNum(wars.past.length)} finished wars`}
              {total > wars.past.length && ` of ${fmtNum(total)} on record`}, newest first.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <WarList wars={wars.past} now={now} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
