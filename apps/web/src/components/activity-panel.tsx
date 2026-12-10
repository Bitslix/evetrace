import { lifetimeGangSizes, lifetimeMonthly, type PvpProfile, type PvpStats } from "@evetrace/analysis";
import { typeIconUrl } from "@evetrace/shared";
import { Heatmap } from "@/components/charts/heatmap";
import { InOutBars } from "@/components/charts/in-out-bars";
import { RankedBars } from "@/components/charts/ranked-bars";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { Stat } from "@/components/stat";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ActivityData } from "@/lib/data/activity";
import { fmtDate, fmtIsk, fmtMonth, fmtNum } from "@/lib/format";
import type { ZkillEntity } from "@/lib/zkill";

const TZ_HINT: Record<string, string> = {
  EUTZ: "Europe – peak around 17–22 UTC",
  USTZ: "Americas – peak around 00–05 UTC",
  AUTZ: "Australia / Asia – peak around 08–14 UTC",
};

/** Killmail activity profile shared by character, corporation and alliance pages. */
export function ActivityPanel({
  data,
  scope,
  zkill,
  summary = true,
  lifetime = null,
}: {
  data: ActivityData;
  /**
   * A pilot's lifetime record from zKillboard: fills the gang sizes and months that our own table
   * (the live feed and the latest ~200 killmails) cannot.
   */
  lifetime?: PvpStats | null;
  scope: "character" | "group";
  /** Whose killmails these are, for the per-month links to zKillboard. */
  zkill: ZkillEntity;
  /** Off where the page already shows the summary strip above its tabs. */
  summary?: boolean;
}) {
  const { totals } = data;
  const killmails = totals.kills + totals.losses;
  const lifetimeGangs = lifetimeGangSizes(lifetime);
  const gangs = lifetimeGangs.length ? lifetimeGangs : data.gangSize;
  const monthly = lifetimeMonthly(data.monthly, lifetime);
  const fromZkb = lifetime?.months.length ? " Lifetime, from zKillboard." : "";
  if (killmails === 0)
    return (
      <EmptyState title="No killmails on record yet" className="rounded-lg border border-dashed py-14">
        Activity builds up as the worker reads the zKillboard feed.
      </EmptyState>
    );
  return (
    <div className="space-y-4">
      {summary && <ActivitySummary data={data} />}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">When active</CardTitle>
            <CardDescription>
              Killmails by weekday and hour (UTC). Basis for timezone and alt comparison.
              {lifetime && " From the killmails on record here: zKillboard gives no hours."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Heatmap heat={data.heat} />
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Kills by gang size</CardTitle>
            <CardDescription>
              Number of attackers on the killmail.{lifetimeGangs.length ? " Lifetime, from zKillboard." : ""}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <RankedBars
              rows={gangs.map((g) => ({ key: g.bucket, label: g.bucket, value: g.kills }))}
              empty="No kills yet."
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Kills and losses per month</CardTitle>
          <CardDescription>Click a bar to open that month on zKillboard.{fromZkb}</CardDescription>
        </CardHeader>
        <CardContent>
          <InOutBars
            data={monthly.map((m) => ({ label: m.month, in: m.kills, out: m.losses }))}
            inLabel="Kills"
            outLabel="Losses"
            zkill={zkill}
          />
        </CardContent>
      </Card>

      <div className={`grid gap-4 md:grid-cols-2 ${scope === "group" ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Ships</CardTitle>
            <CardDescription>Flown on killmails (losses in brackets)</CardDescription>
          </CardHeader>
          <CardContent>
            <RankedBars
              rows={data.ships.map((s) => ({
                key: s.typeId,
                label: (
                  <span className="inline-flex items-center gap-1.5 align-middle">
                    {/* biome-ignore lint/performance/noImgElement: tiny static icon from the EVE image server */}
                    <img
                      loading="lazy"
                      src={typeIconUrl(s.typeId, 32)}
                      alt=""
                      width={16}
                      height={16}
                      className="rounded-sm"
                    />
                    {s.name ?? `#${s.typeId}`}
                  </span>
                ),
                sub: `${s.group ?? ""}${s.lost ? ` (${s.lost} lost)` : ""}`,
                value: s.flown + s.lost,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Regions</CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBars
              rows={data.regions.map((r) => ({ key: r.id, label: r.name ?? `#${r.id}`, value: r.count }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Systems</CardTitle>
          </CardHeader>
          <CardContent>
            <RankedBars
              rows={data.systems.map((s) => ({
                key: s.id,
                label: (
                  <span>
                    {s.name ?? `#${s.id}`} <SecStatus value={s.security} className="text-xs" />
                  </span>
                ),
                sub: s.region,
                value: s.count,
              }))}
            />
          </CardContent>
        </Card>
        {scope === "group" && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Top pilots</CardTitle>
              <CardDescription>Most kills while in this group</CardDescription>
            </CardHeader>
            <CardContent>
              <RankedBars
                rows={data.pilots.map((p) => ({
                  key: p.id,
                  label: <EntityLink kind="character" id={p.id} name={p.name} size={16} />,
                  value: p.kills,
                }))}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

/**
 * One-line killmail profile. `compact` drops kills and ISK (the character header shows them) for
 * the most flown ship and region, so the strip can sit above the tabs without repeating the header.
 *
 * Our table holds only a pilot's latest few hundred killmails. With zKillboard's `lifetime` record
 * at hand, efficiency, solo kills and the active range come from it, so they match the PewPew tab;
 * ship, region and timezone stay ours (zKillboard's stats have no hour of day).
 */
export function ActivitySummary({
  data,
  compact = false,
  lifetime = null,
}: {
  data: ActivityData;
  compact?: boolean;
  lifetime?: PvpProfile | null;
}) {
  const { totals, timezone } = data;
  if (totals.kills + totals.losses === 0 && !lifetime?.kills && !lifetime?.losses) return null;
  const ours =
    totals.iskDestroyed + totals.iskLost > 0
      ? totals.iskDestroyed / (totals.iskDestroyed + totals.iskLost)
      : null;
  const efficiency = lifetime ? lifetime.iskEfficiency : ours;
  const [solo, kills] = lifetime ? [lifetime.soloKills, lifetime.kills] : [totals.solo, totals.kills];
  const ship = data.ships[0];
  const region = data.regions[0];
  return (
    <Card data-ui="activity-summary">
      <CardContent className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        {compact ? (
          <>
            <Stat label="Most flown">
              {ship ? (
                <span className="inline-flex items-center gap-1.5" title={ship.group ?? undefined}>
                  {/* biome-ignore lint/performance/noImgElement: tiny static icon from the EVE image server */}
                  <img
                    loading="lazy"
                    src={typeIconUrl(ship.typeId, 32)}
                    alt=""
                    width={20}
                    height={20}
                    className="rounded-sm"
                  />
                  {ship.name ?? `#${ship.typeId}`}
                </span>
              ) : (
                "–"
              )}
            </Stat>
            <Stat label="Most seen in">{region ? (region.name ?? `#${region.id}`) : "–"}</Stat>
          </>
        ) : (
          <>
            <Stat label="Kills / losses">
              {fmtNum(totals.kills)} / {fmtNum(totals.losses)}
            </Stat>
            <Stat label="ISK destroyed / lost">
              {fmtIsk(totals.iskDestroyed)} / {fmtIsk(totals.iskLost)}
            </Stat>
          </>
        )}
        <Stat label="ISK efficiency">
          {efficiency === null ? "–" : `${(efficiency * 100).toFixed(lifetime ? 1 : 0)}%`}
        </Stat>
        <Stat label="Solo kills">
          {fmtNum(solo)}
          {kills > 0 && (
            <span className="ml-1 text-xs text-muted-foreground">({((solo / kills) * 100).toFixed(0)}%)</span>
          )}
        </Stat>
        <Stat label="Timezone (estimate)">
          {timezone ? (
            <span title={TZ_HINT[timezone.label]}>
              {timezone.label}
              <span className="ml-1 text-xs text-muted-foreground">
                peak {String(timezone.peakHourUtc).padStart(2, "0")}:00 ·{" "}
                {(timezone.confidence * 100).toFixed(0)}% focus
              </span>
            </span>
          ) : (
            "–"
          )}
        </Stat>
        {lifetime?.firstMonth ? (
          <Stat label="Active">
            {fmtMonth(lifetime.firstMonth)} → {fmtMonth(lifetime.lastMonth)}
          </Stat>
        ) : (
          <Stat label="Seen on killmails">
            {fmtDate(data.firstAt)} → {fmtDate(data.lastAt)}
          </Stat>
        )}
      </CardContent>
    </Card>
  );
}
