"use client";

import { LoaderCircleIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from "react";
import type { CharacterTimeline as TimelineData, TimelineSegment } from "@/lib/data/timeline";
import type { CharacterWarSpan } from "@/lib/data/wars";
import { fmtDate, fmtDuration } from "@/lib/format";
import { zkillMonthUrl } from "@/lib/zkill";
import { namePendingTitle } from "../entity/pending-name";
import { LegendItem, SERIES, Segmented } from "./chart-bits";

const DAY = 86_400;
const LABEL_W = 92;
const AXIS_H = 22;
/** Narrowest a stint is drawn, so a change made today is still visible at the "All" zoom. */
const MIN_SEG_W = 10;
const LANES = { corp: 40, alliance: 34, wars: 18, events: 22, sec: 60, kills: 96 } as const;
const WAR = "var(--destructive)";
const GAP = 12;

type Preset = "all" | "5y" | "1y" | "90d";
type Hover =
  | { kind: "segment"; lane: "corp" | "alliance"; seg: TimelineSegment; x: number; y: number }
  | { kind: "event"; label: string; t: number; x: number; y: number }
  | { kind: "war"; span: CharacterWarSpan; corp: string; x: number; y: number }
  | { kind: "kills"; t: number; kills: number; losses: number; x: number; y: number }
  | { kind: "sec"; t: number; value: number; x: number; y: number };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(320, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

function ticks(t0: number, t1: number, maxTicks: number): { t: number; label: string }[] {
  const out: { t: number; label: string }[] = [];
  const span = t1 - t0;
  const d0 = new Date(t0 * 1000);
  if (span > 3 * 365 * DAY) {
    const step = Math.max(1, Math.ceil(span / (365 * DAY) / maxTicks));
    for (let y = d0.getUTCFullYear() + 1; ; y += step) {
      const t = Date.UTC(y, 0, 1) / 1000;
      if (t > t1) break;
      out.push({ t, label: String(y) });
    }
  } else {
    const months = Math.max(1, Math.ceil(span / (30 * DAY) / maxTicks));
    for (let i = 1; ; i += months) {
      const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + i, 1));
      const t = d.getTime() / 1000;
      if (t > t1) break;
      out.push({
        t,
        label:
          d.getUTCMonth() === 0
            ? String(d.getUTCFullYear())
            : d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" }),
      });
    }
  }
  return out;
}

/**
 * Swimlane timeline: corporations, alliances, rename/biomass events, security status and
 * killmail activity on one shared time axis. Drag to zoom, double-click to reset.
 */
/** A point where the character left a corp as it went to war (or sat a war out). */
export interface TimelineDodge {
  t: number;
  label: string;
}

export function CharacterTimeline({
  data,
  now,
  characterId,
  wars = [],
  dodges = [],
  killsLoading = null,
}: {
  data: TimelineData;
  now: number;
  characterId: number;
  /** War time of the character's corps, clipped to the stints. */
  wars?: CharacterWarSpan[];
  dodges?: TimelineDodge[];
  /**
   * The worker is pulling killmails from zKillboard: the Killmails lane says how far it is (queue
   * position, retry) until it is done.
   */
  killsLoading?: { text: string; title: string } | null;
}) {
  const router = useRouter();
  const [ref, width] = useWidth();
  // A character the worker has not filled yet has no birthday or history: keep at least 30 days
  // on the axis, so the scale never divides by a zero span.
  const known = Math.min(
    data.birthday ?? now,
    ...data.corps.map((c) => c.start),
    ...data.kills.map((k) => k.t),
  );
  const origin = Math.min(known, now - 30 * DAY);
  const [range, setRange] = useState<[number, number]>([origin, now]);
  const [preset, setPreset] = useState<Preset>("all");
  const [hover, setHover] = useState<Hover | null>(null);
  const [cursorX, setCursorX] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const plotW = width - LABEL_W;
  const [t0, t1] = range;
  const x = (t: number) => LABEL_W + ((t - t0) / (t1 - t0)) * plotW;
  const tAt = (px: number) => t0 + ((px - LABEL_W) / plotW) * (t1 - t0);

  const showSec = data.sec.length > 0;
  const showWars = wars.length > 0;
  const lanes = useMemo(() => {
    const list: { key: keyof typeof LANES; label: string }[] = [
      { key: "corp", label: "Corporation" },
      { key: "alliance", label: "Alliance" },
    ];
    if (showWars) list.push({ key: "wars", label: "Wars" });
    list.push({ key: "events", label: "Events" });
    if (showSec) list.push({ key: "sec", label: "Security" });
    list.push({ key: "kills", label: "Killmails" });
    let y = AXIS_H + 4;
    return list.map((l) => {
      const lane = { ...l, y, h: LANES[l.key] };
      y += LANES[l.key] + GAP;
      return lane;
    });
  }, [showSec, showWars]);
  const height = (lanes.at(-1)?.y ?? 0) + (lanes.at(-1)?.h ?? 0) + 4;
  const lane = (k: keyof typeof LANES) => lanes.find((l) => l.key === k) as { y: number; h: number };

  const applyPreset = (p: Preset) => {
    setPreset(p);
    const days = { all: 0, "5y": 5 * 365, "1y": 365, "90d": 90 }[p];
    setRange([p === "all" ? origin : Math.max(origin, now - days * DAY), now]);
  };

  const localX = (e: ReactPointerEvent<SVGSVGElement>) =>
    e.clientX - e.currentTarget.getBoundingClientRect().left;

  /**
   * Pixel extents per stint. A stint of a few hours is under a pixel on a multi-year axis, which
   * hid a fresh corp change entirely; every stint gets MIN_SEG_W, taken from the older one before it.
   */
  const extents = (segs: TimelineSegment[]) => {
    const visible = segs
      .filter((s) => (s.end ?? now) >= t0 && s.start <= t1)
      .sort((a, b) => a.start - b.start || a.id - b.id);
    const out = new Map<TimelineSegment, [number, number]>();
    let limit = width;
    for (let k = visible.length - 1; k >= 0; k--) {
      const s = visible[k] as TimelineSegment;
      const right = Math.min(limit, x(s.end ?? now));
      const left = Math.max(LABEL_W, Math.min(x(s.start), right - MIN_SEG_W));
      out.set(s, [left, right]);
      limit = Math.min(limit, left);
    }
    return out;
  };

  const segments = (segs: TimelineSegment[], laneKey: "corp" | "alliance") => {
    const { y, h } = lane(laneKey);
    const ext = extents(segs);
    return segs.map((s, i) => {
      const span = ext.get(s);
      if (!span) return null;
      const [x0, x1] = span;
      const w = Math.max(1, x1 - x0 - 2); // 2px surface gap between neighbours
      const current = s.end === null;
      const fill = laneKey === "alliance" ? SERIES.third : s.npc ? "var(--muted-foreground)" : SERIES.in;
      // Not named yet: the bare id, pulsing, until the page's poll brings the name.
      const label = s.ticker ? `${s.ticker}` : (s.name ?? `#${s.id}`);
      const full = s.name ?? `#${s.id}`;
      const text = w > full.length * 7 + 14 ? full : w > label.length * 7 + 14 ? label : "";
      return (
        // biome-ignore lint/a11y/noStaticElementInteractions: SVG mark with hover readout; same data is in the history table
        <g
          // biome-ignore lint/suspicious/noArrayIndexKey: ESI lists some stints twice with the same corp and start; the list is fixed per render
          key={`${laneKey}-${s.id}-${s.start}-${i}`}
          className="cursor-pointer"
          onPointerEnter={() => setHover({ kind: "segment", lane: laneKey, seg: s, x: x0 + w / 2, y })}
          onPointerLeave={() => setHover(null)}
          onClick={() => router.push(`/${laneKey === "corp" ? "corporation" : "alliance"}/${s.id}`)}
        >
          {/* Tinted body + solid leading edge: keeps labels in text ink readable on both themes. */}
          <rect x={x0} y={y} width={w} height={h} rx={3} fill={fill} fillOpacity={s.npc ? 0.14 : 0.24} />
          {/* The current stint always carries a solid edge, NPC or not, so "where now" is never lost. */}
          {(!s.npc || current) && (
            <rect x={x0} y={y} width={Math.min(3, w)} height={h} rx={1.5} fill={fill} />
          )}
          {text && (
            <text
              x={x0 + 7}
              y={y + h / 2}
              dominantBaseline="middle"
              fontSize={12}
              fill={s.npc || !s.name ? "var(--muted-foreground)" : "var(--foreground)"}
              className={`pointer-events-none ${s.name ? "" : "animate-pulse"}`}
            >
              {text}
            </text>
          )}
        </g>
      );
    });
  };

  const killsLane = lane("kills");
  const maxK = Math.max(1, ...data.kills.map((k) => Math.max(k.kills, k.losses)));
  const mid = killsLane.y + killsLane.h / 2;

  const secLane = showSec ? lane("sec") : null;
  const secY = (v: number) => (secLane ? secLane.y + secLane.h / 2 - (v / 10) * (secLane.h / 2) : 0);
  const secPoints = [
    ...data.sec,
    ...(data.sec.length ? [{ t: now, value: (data.sec.at(-1) as { value: number }).value }] : []),
  ];
  // Step line: sec status holds until the next snapshot.
  const secPath = secPoints
    .map((p, i) => {
      const px = Math.min(Math.max(x(p.t), LABEL_W), width);
      const prev = secPoints[i - 1];
      return i === 0
        ? `M${px},${secY(p.value)}`
        : `L${px},${secY(prev?.value ?? p.value)} L${px},${secY(p.value)}`;
    })
    .join(" ");

  const eventsLane = lane("events");
  const corpName = (id: number) => {
    const c = data.corps.find((x) => x.id === id);
    return c ? `${c.name ?? `#${id}`}${c.ticker ? ` [${c.ticker}]` : ""}` : `#${id}`;
  };
  const events = [
    ...data.events.map((e) => ({ ...e, war: false })),
    ...dodges.map((d) => ({ t: d.t, kind: "war" as const, label: d.label, war: true })),
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-4">
        <Segmented<Preset>
          value={preset}
          onChange={applyPreset}
          options={[
            { value: "all", label: "All" },
            { value: "5y", label: "5 years" },
            { value: "1y", label: "1 year" },
            { value: "90d", label: "90 days" },
          ]}
        />
        <LegendItem color={SERIES.in} label="Player corp" />
        <LegendItem color="color-mix(in oklab, var(--muted-foreground) 30%, transparent)" label="NPC corp" />
        <LegendItem color={SERIES.third} label="Alliance" />
        {showWars && (
          <LegendItem color="color-mix(in oklab, var(--destructive) 45%, transparent)" label="Corp at war" />
        )}
        {dodges.length > 0 && <LegendItem color={WAR} label="Left at war" />}
        {data.events.some((e) => e.kind === "bazaar") && (
          <LegendItem color="var(--sec-04)" label="Sale thread (indication)" />
        )}
        <LegendItem color={SERIES.in} label="Kills ↑" />
        <LegendItem color={SERIES.out} label="Losses ↓" />
        <span className="text-xs text-muted-foreground">Drag to zoom · double-click to reset</span>
      </div>
      <div ref={ref} className="relative select-none">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Character timeline"
          onPointerMove={(e) => {
            const px = localX(e);
            setCursorX(px >= LABEL_W ? px : null);
            if (drag) setDrag({ ...drag, to: px });
          }}
          onPointerLeave={() => {
            setCursorX(null);
            setDrag(null);
          }}
          onPointerDown={(e) => {
            const px = localX(e);
            if (px >= LABEL_W) setDrag({ from: px, to: px });
          }}
          onPointerUp={() => {
            if (drag && Math.abs(drag.to - drag.from) > 8) {
              const a = tAt(Math.min(drag.from, drag.to));
              const b = tAt(Math.max(drag.from, drag.to));
              if (b - a > DAY) {
                setRange([a, b]);
                setPreset("all");
              }
            }
            setDrag(null);
          }}
          onDoubleClick={() => applyPreset("all")}
        >
          <defs>
            <clipPath id="tl-plot">
              <rect x={LABEL_W} y={0} width={plotW} height={height} />
            </clipPath>
          </defs>
          {/* axis + gridlines */}
          {ticks(t0, t1, Math.max(3, Math.floor(plotW / 90))).map((tk) => (
            <g key={tk.t}>
              <line x1={x(tk.t)} x2={x(tk.t)} y1={AXIS_H - 4} y2={height} stroke="var(--border)" />
              <text x={x(tk.t) + 4} y={AXIS_H - 8} fontSize={12} fill="var(--muted-foreground)">
                {tk.label}
              </text>
            </g>
          ))}
          {lanes.map((l) => (
            <text
              key={l.key}
              x={0}
              y={l.y + l.h / 2}
              dominantBaseline="middle"
              fontSize={12}
              fill="var(--muted-foreground)"
            >
              {l.label}
            </text>
          ))}
          <g clipPath="url(#tl-plot)">
            {data.birthday && data.birthday >= t0 && (
              <line
                x1={x(data.birthday)}
                x2={x(data.birthday)}
                y1={AXIS_H}
                y2={height}
                stroke="var(--primary)"
                strokeWidth={2}
              />
            )}
            {segments(data.corps, "corp")}
            {segments(data.alliances, "alliance")}
            {showWars &&
              wars.map((w) => {
                const wl = lane("wars");
                const x0 = Math.max(LABEL_W, x(w.start));
                const ww = Math.max(3, x(w.end) - x0);
                return (
                  <rect
                    key={`war-${w.corporationId}-${w.start}`}
                    x={x0}
                    y={wl.y}
                    width={ww}
                    height={wl.h}
                    rx={2}
                    fill={WAR}
                    fillOpacity={0.4}
                    onPointerEnter={() =>
                      setHover({
                        kind: "war",
                        span: w,
                        corp: corpName(w.corporationId),
                        x: x0 + ww / 2,
                        y: wl.y,
                      })
                    }
                    onPointerLeave={() => setHover(null)}
                  />
                );
              })}
            {events.map((e) => (
              <g
                key={`${e.t}-${e.label}`}
                onPointerEnter={() =>
                  setHover({ kind: "event", label: e.label, t: e.t, x: x(e.t), y: eventsLane.y })
                }
                onPointerLeave={() => setHover(null)}
              >
                <rect
                  x={x(e.t) - 8}
                  y={eventsLane.y - 2}
                  width={16}
                  height={eventsLane.h + 4}
                  fill="transparent"
                />
                <circle
                  cx={x(e.t)}
                  cy={eventsLane.y + eventsLane.h / 2}
                  r={5}
                  fill={
                    e.war
                      ? WAR
                      : e.kind === "biomassed"
                        ? SERIES.out
                        : e.kind === "bazaar"
                          ? "var(--sec-04)"
                          : "var(--primary)"
                  }
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              </g>
            ))}
            {secLane && (
              <>
                <line x1={LABEL_W} x2={width} y1={secY(0)} y2={secY(0)} stroke="var(--border)" />
                <path d={secPath} fill="none" stroke={SERIES.in} strokeWidth={2} />
                {data.sec.map((p) => (
                  <g
                    key={p.t}
                    onPointerEnter={() =>
                      setHover({ kind: "sec", t: p.t, value: p.value, x: x(p.t), y: secLane.y })
                    }
                    onPointerLeave={() => setHover(null)}
                  >
                    <circle cx={x(p.t)} cy={secY(p.value)} r={10} fill="transparent" />
                    <circle
                      cx={x(p.t)}
                      cy={secY(p.value)}
                      r={3.5}
                      fill={SERIES.in}
                      stroke="var(--card)"
                      strokeWidth={2}
                    />
                  </g>
                ))}
              </>
            )}
            <line x1={LABEL_W} x2={width} y1={mid} y2={mid} stroke="var(--border)" />
            {data.kills.map((k) => {
              const next = new Date(k.t * 1000);
              const end = Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 1) / 1000;
              const bx = x(k.t);
              const bw = Math.max(2, x(end) - bx - 2);
              const hk = (k.kills / maxK) * (killsLane.h / 2 - 2);
              const hl = (k.losses / maxK) * (killsLane.h / 2 - 2);
              // Each month links to zKillboard: the upper half to its kills, the lower half to its losses.
              const url = (side: "kills" | "losses") =>
                zkillMonthUrl(
                  { kind: "character", id: characterId },
                  next.getUTCFullYear(),
                  next.getUTCMonth() + 1,
                  side,
                );
              const label = next.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
              return (
                <g
                  key={k.t}
                  className="cursor-pointer"
                  onPointerEnter={() => setHover({ kind: "kills", ...k, x: bx + bw / 2, y: killsLane.y })}
                  onPointerLeave={() => setHover(null)}
                >
                  {(["kills", "losses"] as const).map((side) => {
                    const n = side === "kills" ? k.kills : k.losses;
                    const h = side === "kills" ? hk : hl;
                    return (
                      <a
                        key={side}
                        href={url(side)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`${n} ${side} in ${label} on zKillboard`}
                        // A click must not start a zoom drag on the plot.
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <rect
                          x={bx - 2}
                          y={side === "kills" ? killsLane.y : mid}
                          width={bw + 4}
                          height={killsLane.h / 2}
                          fill="transparent"
                        />
                        {n > 0 && (
                          <rect
                            x={bx}
                            y={side === "kills" ? mid - h : mid}
                            width={bw}
                            height={h}
                            rx={1.5}
                            fill={side === "kills" ? SERIES.in : SERIES.out}
                          />
                        )}
                      </a>
                    );
                  })}
                </g>
              );
            })}
            {killsLoading && (
              <text
                x={LABEL_W + plotW / 2}
                y={killsLane.y + 14}
                textAnchor="middle"
                className="animate-pulse fill-muted-foreground text-[11px]"
                pointerEvents="none"
                data-ui="kills-loading"
              >
                <title>{killsLoading.title}</title>
                {killsLoading.text}
              </text>
            )}
          </g>
          {cursorX !== null && !drag && (
            <line
              x1={cursorX}
              x2={cursorX}
              y1={AXIS_H}
              y2={height}
              stroke="var(--muted-foreground)"
              strokeOpacity={0.5}
              pointerEvents="none"
            />
          )}
          {drag && (
            <rect
              x={Math.min(drag.from, drag.to)}
              y={AXIS_H}
              width={Math.abs(drag.to - drag.from)}
              height={height - AXIS_H}
              fill="var(--primary)"
              fillOpacity={0.12}
              pointerEvents="none"
            />
          )}
        </svg>
        {cursorX !== null && !hover && (
          <div
            className="pointer-events-none absolute top-0 rounded bg-popover px-1.5 tabular-nums text-[10px] text-muted-foreground"
            style={{ left: Math.min(cursorX + 6, width - 80) }}
          >
            {fmtDate(tAt(cursorX))}
          </div>
        )}
        {hover && <HoverCard hover={hover} now={now} width={width} />}
      </div>
    </div>
  );
}

function HoverCard({ hover, now, width }: { hover: Hover; now: number; width: number }) {
  const left = Math.min(Math.max(hover.x - 120, 0), width - 250);
  let body: React.ReactNode;
  if (hover.kind === "segment") {
    const s = hover.seg;
    body = (
      <>
        <div className="font-medium">
          {s.name ?? `#${s.id}`}{" "}
          {s.ticker && <span className="tabular-nums text-muted-foreground">[{s.ticker}]</span>}
        </div>
        {!s.name && (
          <div className="flex max-w-60 items-start gap-1 text-muted-foreground">
            <LoaderCircleIcon className="mt-0.5 size-3 shrink-0 animate-spin text-primary" aria-hidden />
            {namePendingTitle({ live: true })}
          </div>
        )}
        <div className="text-muted-foreground">
          {fmtDate(s.start)} → {s.end ? fmtDate(s.end) : "now"} · {fmtDuration((s.end ?? now) - s.start)}
          {s.npc ? " · NPC corp" : ""}
        </div>
        <div className="text-muted-foreground">Click to open</div>
      </>
    );
  } else if (hover.kind === "war") {
    const w = hover.span;
    body = (
      <>
        <div className="font-medium">{hover.corp} at war</div>
        <div className="text-muted-foreground">
          {fmtDate(w.start)} → {w.ongoing ? "now" : fmtDate(w.end)} · {fmtDuration(w.end - w.start)}
        </div>
        <div className="text-muted-foreground">
          {w.wars === 1 ? "1 war" : `${w.wars} wars`} (own or alliance) while this character was a member
        </div>
      </>
    );
  } else if (hover.kind === "event") {
    body = (
      <>
        <div className="font-medium">{hover.label}</div>
        <div className="text-muted-foreground">detected {fmtDate(hover.t)}</div>
      </>
    );
  } else if (hover.kind === "sec") {
    body = (
      <>
        <div className="font-medium">Security status {hover.value.toFixed(2)}</div>
        <div className="text-muted-foreground">recorded {fmtDate(hover.t)}</div>
      </>
    );
  } else {
    body = (
      <>
        <div className="font-medium">
          {new Date(hover.t * 1000).toLocaleString("en-GB", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}
        </div>
        <div className="text-muted-foreground">
          {hover.kills} kills · {hover.losses} losses
        </div>
        <div className="text-muted-foreground">Click to open on zKillboard (new tab)</div>
      </>
    );
  }
  return (
    <div
      className="pointer-events-none absolute z-10 w-60 rounded-md border bg-popover px-3 py-2 text-xs"
      style={{ left, top: Math.max(hover.y - 70, 0) }}
    >
      {body}
    </div>
  );
}
