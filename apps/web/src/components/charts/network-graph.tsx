"use client";

import { portraitUrl } from "@evetrace/shared";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import type { Network, NetworkNode } from "@/lib/data/network";
import { LegendItem, SERIES } from "./chart-bits";

const ROLE_COLOR: Record<NetworkNode["role"], string> = {
  main: "var(--primary)",
  alt: SERIES.out,
  copilot: SERIES.in,
  both: SERIES.third,
};
const ROLE_LABEL: Record<NetworkNode["role"], string> = {
  main: "This character",
  alt: "Possible alt",
  copilot: "Flies with",
  both: "Alt & flies with",
};

interface Pos {
  x: number;
  y: number;
}

/**
 * Tiny deterministic force layout (repulsion + springs + centering). With ≤ 30 nodes a few
 * hundred synchronous iterations are cheaper than pulling in a physics library.
 */
function layout(net: Network, w: number, h: number): Map<number, Pos> {
  const ids = net.nodes.map((n) => n.id);
  const pos = new Map<number, Pos & { vx: number; vy: number }>();
  const main = ids[0];
  ids.forEach((id, i) => {
    const a = (i / Math.max(1, ids.length - 1)) * Math.PI * 2;
    const r = i === 0 ? 0 : Math.min(w, h) * 0.35;
    pos.set(id, { x: w / 2 + Math.cos(a) * r, y: h / 2 + Math.sin(a) * r, vx: 0, vy: 0 });
  });
  // Stronger alt evidence → shorter spring towards the main character.
  const springs = net.edges.map((e) => {
    const len = e.kind === "alt" ? 170 - Math.min(100, e.weight) : 150 - Math.min(60, e.weight * 3);
    return { ...e, len: Math.max(70, len) };
  });
  const k = 1800;
  for (let it = 0; it < 320; it++) {
    const cool = 1 - it / 320;
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = pos.get(ids[i] as number);
        const b = pos.get(ids[j] as number);
        if (!a || !b) continue;
        const dx = a.x - b.x || 0.01;
        const dy = a.y - b.y || 0.01;
        const d2 = Math.max(dx * dx + dy * dy, 100);
        const f = k / d2;
        const d = Math.sqrt(d2);
        a.vx += (dx / d) * f;
        a.vy += (dy / d) * f;
        b.vx -= (dx / d) * f;
        b.vy -= (dy / d) * f;
      }
    for (const s of springs) {
      const a = pos.get(s.a);
      const b = pos.get(s.b);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const f = (d - s.len) * 0.02;
      a.vx += (dx / d) * f;
      a.vy += (dy / d) * f;
      b.vx -= (dx / d) * f;
      b.vy -= (dy / d) * f;
    }
    for (const [id, p] of pos) {
      if (id === main) {
        p.x = w / 2;
        p.y = h / 2;
        p.vx = p.vy = 0;
        continue;
      }
      p.vx += (w / 2 - p.x) * 0.002;
      p.vy += (h / 2 - p.y) * 0.002;
      p.x = Math.min(w - 30, Math.max(30, p.x + Math.max(-20, Math.min(20, p.vx)) * cool));
      p.y = Math.min(h - 30, Math.max(30, p.y + Math.max(-20, Math.min(20, p.vy)) * cool));
      p.vx *= 0.6;
      p.vy *= 0.6;
    }
  }
  return pos;
}

export function NetworkGraph({ data }: { data: Network }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [hover, setHover] = useState<number | null>(null);
  const height = 440;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(320, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pos = useMemo(() => layout(data, width, height), [data, width]);
  const byId = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data]);
  const neighbours = useMemo(() => {
    if (hover === null) return null;
    const s = new Set([hover]);
    for (const e of data.edges) {
      if (e.a === hover) s.add(e.b);
      if (e.b === hover) s.add(e.a);
    }
    return s;
  }, [hover, data]);

  if (data.nodes.length < 2)
    return (
      <EmptyState title="No connections yet" className="py-16">
        The network grows from shared killmails and alt candidates.
      </EmptyState>
    );

  const maxCopilot = Math.max(1, ...data.edges.filter((e) => e.kind === "copilot").map((e) => e.weight));
  const hovered = hover !== null ? byId.get(hover) : undefined;
  const roles = [...new Set(data.nodes.map((n) => n.role))];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-4">
        {(["main", "alt", "copilot", "both"] as const)
          .filter((r) => roles.includes(r))
          .map((r) => (
            <LegendItem key={r} color={ROLE_COLOR[r]} label={ROLE_LABEL[r]} />
          ))}
        <span className="text-xs text-muted-foreground">· dashed = alt signal, solid = shared killmails</span>
      </div>
      <div ref={ref} className="relative w-full">
        <svg width={width} height={height} className="block" role="img" aria-label="Character network">
          <title>Character network</title>
          <g>
            {data.edges.map((e) => {
              const a = pos.get(e.a);
              const b = pos.get(e.b);
              if (!a || !b) return null;
              const dim = neighbours && !(neighbours.has(e.a) && neighbours.has(e.b));
              return (
                <line
                  key={`${e.kind}:${e.a}:${e.b}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={e.kind === "alt" ? SERIES.out : SERIES.in}
                  strokeWidth={e.kind === "alt" ? 1.5 : 1 + (e.weight / maxCopilot) * 3}
                  strokeDasharray={e.kind === "alt" ? "5 4" : undefined}
                  strokeOpacity={dim ? 0.08 : e.kind === "alt" ? 0.85 : 0.5}
                />
              );
            })}
          </g>
          {data.nodes.map((n) => {
            const p = pos.get(n.id);
            if (!p) return null;
            const r = n.role === "main" ? 22 : 14 + Math.min(6, n.score / 15 + Math.sqrt(n.sharedKills));
            const dim = neighbours && !neighbours.has(n.id);
            return (
              // biome-ignore lint/a11y/useSemanticElements: SVG group acting as a link
              <g
                key={n.id}
                role="link"
                tabIndex={0}
                aria-label={`${n.name ?? n.id}: ${ROLE_LABEL[n.role]}`}
                transform={`translate(${p.x},${p.y})`}
                opacity={dim ? 0.25 : 1}
                className="cursor-pointer outline-none [&:focus-visible>circle:first-child]:stroke-foreground"
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(n.id)}
                onBlur={() => setHover(null)}
                onClick={() => router.push(`/character/${n.id}`)}
                onKeyDown={(ev) => ev.key === "Enter" && router.push(`/character/${n.id}`)}
              >
                <circle r={r + 2.5} fill="var(--card)" stroke={ROLE_COLOR[n.role]} strokeWidth={2.5} />
                <clipPath id={`nc-${n.id}`}>
                  <circle r={r} />
                </clipPath>
                <image
                  href={portraitUrl(n.id, 64)}
                  x={-r}
                  y={-r}
                  width={r * 2}
                  height={r * 2}
                  clipPath={`url(#nc-${n.id})`}
                />
                {(n.role === "main" || hover === n.id || (n.role !== "copilot" && n.score >= 35)) && (
                  <text
                    y={r + 15}
                    textAnchor="middle"
                    className="fill-foreground text-[11px]"
                    paintOrder="stroke"
                    stroke="var(--card)"
                    strokeWidth={3}
                  >
                    {n.name ?? `#${n.id}`}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {hovered && hovered.role !== "main" && (
          <div className="pointer-events-none absolute top-2 left-2 rounded-md border bg-popover px-3 py-2 text-xs">
            <div className="font-medium">{hovered.name ?? `#${hovered.id}`}</div>
            <div className="text-muted-foreground">{ROLE_LABEL[hovered.role]}</div>
            {hovered.score > 0 && <div>Alt score: {hovered.score}</div>}
            {hovered.sharedKills > 0 && <div>Shared killmails: {hovered.sharedKills}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
