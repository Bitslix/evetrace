"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Segmented } from "@/components/charts/chart-bits";
import type { TimelineSegment } from "@/lib/data/timeline";
import { fmtDate, fmtDuration } from "@/lib/format";
import { charColor } from "./colors";

const YEAR = 365.25 * 86_400;
const LABEL_W = 150;
const ROW_H = 26;
const AXIS_H = 22;

type Range = "all" | "5y" | "1y";

interface Row {
  id: number;
  name: string | null;
  birthday: number | null;
  corps: TimelineSegment[];
}

/**
 * All compared characters' corp histories on one time axis. Corps shared by two or more of them
 * are drawn solid in the character's colour; everything else is faded so overlaps stand out.
 * Hovering a segment highlights the same corp in every row.
 */
export function CompareTimeline({ rows, shared, now }: { rows: Row[]; shared: number[]; now: number }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [range, setRange] = useState<Range>("all");
  const [hover, setHover] = useState<{ corp: number; row: number; seg: TimelineSegment; x: number } | null>(
    null,
  );
  const sharedSet = useMemo(() => new Set(shared), [shared]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(360, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const first = Math.min(
    ...rows.flatMap((r) => [r.birthday ?? Number.POSITIVE_INFINITY, ...r.corps.map((c) => c.start)]),
    now - YEAR,
  );
  const from = range === "all" ? first : Math.max(first, now - (range === "5y" ? 5 : 1) * YEAR);
  const plotW = width - LABEL_W - 8;
  const x = (t: number) => LABEL_W + ((Math.max(from, Math.min(now, t)) - from) / (now - from)) * plotW;
  const height = AXIS_H + rows.length * ROW_H + 6;

  const ticks = useMemo(() => {
    const out: { t: number; label: string }[] = [];
    const span = now - from;
    const startYear = new Date(from * 1000).getUTCFullYear();
    const endYear = new Date(now * 1000).getUTCFullYear();
    const step = span > 12 * YEAR ? 2 : 1;
    for (let y = startYear + 1; y <= endYear; y += step)
      out.push({ t: Date.UTC(y, 0, 1) / 1000, label: String(y) });
    if (span < 2 * YEAR) {
      out.length = 0;
      for (let m = 0; m < 30; m++) {
        const d = new Date(from * 1000);
        const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m + 1, 1) / 1000;
        if (t > now) break;
        const md = new Date(t * 1000);
        if (span > YEAR && md.getUTCMonth() % 3 !== 0) continue;
        out.push({
          t,
          label: md.toLocaleString("en", {
            month: "short",
            year: md.getUTCMonth() === 0 ? "2-digit" : undefined,
            timeZone: "UTC",
          }),
        });
      }
    }
    return out;
  }, [from, now]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-foreground/70" /> shared player corp
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-foreground/20" /> other player corp
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-muted-foreground/15" /> NPC corp
          </span>
        </div>
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: "all", label: "All" },
            { value: "5y", label: "5 years" },
            { value: "1y", label: "1 year" },
          ]}
        />
      </div>
      <div ref={ref} className="relative w-full">
        <svg
          width={width}
          height={height}
          className="block"
          role="img"
          aria-label="Corporation histories on a shared time axis"
        >
          <title>Corporation histories on a shared time axis</title>
          {ticks.map((t) => (
            <g key={t.t}>
              <line
                x1={x(t.t)}
                x2={x(t.t)}
                y1={AXIS_H - 4}
                y2={height}
                stroke="var(--border)"
                strokeOpacity={0.6}
              />
              <text x={x(t.t)} y={12} textAnchor="middle" className="fill-muted-foreground text-[10px]">
                {t.label}
              </text>
            </g>
          ))}
          {rows.map((r, ri) => {
            const y = AXIS_H + ri * ROW_H;
            const color = charColor(ri);
            return (
              <g key={r.id}>
                <rect x={0} y={y + 7} width={4} height={ROW_H - 14} rx={2} fill={color} />
                <text x={10} y={y + ROW_H / 2 + 4} className="fill-foreground text-[12px]">
                  {(r.name ?? `#${r.id}`).slice(0, 20)}
                </text>
                {r.birthday && r.birthday > from && (
                  <circle cx={x(r.birthday)} cy={y + ROW_H / 2} r={3} fill="var(--muted-foreground)">
                    <title>{`Created ${fmtDate(r.birthday)}`}</title>
                  </circle>
                )}
                {r.corps.map((s) => {
                  const end = s.end ?? now;
                  if (end < from) return null;
                  const x1 = x(s.start);
                  const w = Math.max(2, x(end) - x1 - 1);
                  const isShared = sharedSet.has(s.id);
                  const active = hover?.corp === s.id;
                  const dim = hover && !active;
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: SVG rect acting as a link
                    <rect
                      key={`${s.id}:${s.start}`}
                      role="link"
                      tabIndex={0}
                      aria-label={`${s.name ?? s.id}, ${fmtDate(s.start)} to ${s.end ? fmtDate(s.end) : "now"}`}
                      x={x1}
                      y={y + 5}
                      width={w}
                      height={ROW_H - 10}
                      rx={3}
                      fill={s.npc ? "var(--muted-foreground)" : color}
                      fillOpacity={(s.npc ? 0.2 : isShared ? 1 : 0.25) * (dim ? 0.35 : 1)}
                      stroke={active ? "var(--foreground)" : "none"}
                      strokeWidth={1.5}
                      className="cursor-pointer outline-none"
                      onMouseEnter={() => setHover({ corp: s.id, row: ri, seg: s, x: x1 + w / 2 })}
                      onMouseLeave={() => setHover(null)}
                      onFocus={() => setHover({ corp: s.id, row: ri, seg: s, x: x1 + w / 2 })}
                      onBlur={() => setHover(null)}
                      onClick={() => router.push(`/corporation/${s.id}`)}
                      onKeyDown={(e) => e.key === "Enter" && router.push(`/corporation/${s.id}`)}
                    />
                  );
                })}
              </g>
            );
          })}
        </svg>
        {hover && (
          <div
            className="pointer-events-none absolute z-10 min-w-48 -translate-x-1/2 rounded-md border bg-popover px-3 py-2 text-xs"
            style={{
              left: Math.min(width - 110, Math.max(110, hover.x)),
              top: AXIS_H + (hover.row + 1) * ROW_H + 4,
            }}
          >
            <div className="font-medium">
              {hover.seg.name ?? `#${hover.seg.id}`}
              {hover.seg.ticker && (
                <span className="ml-1 tabular-nums text-muted-foreground">[{hover.seg.ticker}]</span>
              )}
            </div>
            <div className="text-muted-foreground">
              {fmtDate(hover.seg.start)} – {hover.seg.end ? fmtDate(hover.seg.end) : "now"} ·{" "}
              {fmtDuration((hover.seg.end ?? now) - hover.seg.start)}
            </div>
            {rows.map((r, ri) => {
              if (ri === hover.row) return null;
              const st = r.corps.filter((c) => c.id === hover.corp);
              if (!st.length) return null;
              return (
                <div key={r.id} className="mt-1 flex items-center gap-1.5">
                  <span className="size-2 rounded-sm" style={{ background: charColor(ri) }} />
                  <span className="truncate">{r.name}</span>
                  <span className="ml-auto text-muted-foreground">
                    {st.map((c) => `${fmtDate(c.start)}–${c.end ? fmtDate(c.end) : "now"}`).join(", ")}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
