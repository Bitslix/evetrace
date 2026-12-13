"use client";

import { portraitUrl } from "@evetrace/shared";
import { LoaderCircleIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import type { Network, NetworkEdge, NetworkNode } from "@/lib/data/network";
import { namePendingTitle } from "../entity/pending-name";
import { LegendItem, SERIES } from "./chart-bits";

const ROLE_COLOR: Record<NetworkNode["role"], string> = {
  main: "var(--primary)",
  alt: SERIES.out,
  copilot: SERIES.in,
  both: SERIES.third,
  linked: "var(--series-5)",
};
const ROLE_LABEL: Record<NetworkNode["role"], string> = {
  main: "This character",
  alt: "Possible alt",
  copilot: "Flies with",
  both: "Alt & flies with",
  linked: "Possible alt via a candidate",
};

/** Dash patterns: an alt signal dashed, one through a candidate dotted, shared killmails solid. */
const DASH: Record<NetworkEdge["kind"], string | undefined> = {
  alt: "5 4",
  chain: "1.5 3.5",
  copilot: undefined,
};

interface Pos {
  x: number;
  y: number;
}

/** Room kept free at the edges: node radius plus the name label under it. */
const PAD_X = 40;
const PAD_Y = 36;

/** Taller box for bigger networks, so the nodes are not squeezed into one band. */
const heightFor = (nodes: number) => Math.round(Math.min(560, Math.max(380, 340 + nodes * 9)));

/**
 * Tiny deterministic force layout (Fruchterman–Reingold) sized to the box: the ideal distance
 * between nodes follows from the area per node, so a wide box spreads the network instead of
 * keeping it in a fixed-size clump. Afterwards the result is stretched to fill the box. With
 * ≤ 30 nodes a few hundred synchronous iterations are cheaper than a physics library.
 */
function layout(net: Network, w: number, h: number): Map<number, Pos> {
  const ids = net.nodes.map((n) => n.id);
  const main = ids[0];
  const cx = w / 2;
  const cy = h / 2;
  const iw = w - 2 * PAD_X;
  const ih = h - 2 * PAD_Y;
  // Ideal distance: the side of the square each node would get on its own.
  const L = Math.min(240, Math.max(70, Math.sqrt((iw * ih) / Math.max(1, ids.length)) * 0.8));

  const pos = new Map<number, Pos & { dx: number; dy: number }>();
  ids.forEach((id, i) => {
    const a = (i / Math.max(1, ids.length - 1)) * Math.PI * 2;
    const r = i === 0 ? 0 : L;
    pos.set(id, { x: cx + Math.cos(a) * r * (w / h), y: cy + Math.sin(a) * r, dx: 0, dy: 0 });
  });
  // Stronger alt evidence / more shared killmails → a shorter edge.
  const springs = net.edges.map((e) => ({
    ...e,
    len: L * (e.kind === "copilot" ? 1.1 - Math.min(0.4, e.weight / 50) : 1 - Math.min(0.5, e.weight / 200)),
  }));
  // Pull towards the middle, harder vertically: the box is wider than tall.
  const gx = 0.01;
  const gy = 0.01 * Math.max(1, w / h);
  const steps = 300;
  for (let it = 0; it < steps; it++) {
    const temp = L * 0.5 * (1 - it / steps) + 1;
    for (const p of pos.values()) {
      p.dx = (cx - p.x) * gx * L;
      p.dy = (cy - p.y) * gy * L;
    }
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const a = pos.get(ids[i] as number);
        const b = pos.get(ids[j] as number);
        if (!a || !b) continue;
        const dx = a.x - b.x || 0.01 * (i - j);
        const dy = a.y - b.y || 0.01;
        const d = Math.max(1, Math.hypot(dx, dy));
        // Only neighbours push: a big cluster would otherwise shove loosely tied nodes (alts with a
        // single edge) to the far edge of the box.
        if (d > 2 * L) continue;
        const f = (L * L) / d;
        a.dx += (dx / d) * f;
        a.dy += (dy / d) * f;
        b.dx -= (dx / d) * f;
        b.dy -= (dy / d) * f;
      }
    for (const s of springs) {
      const a = pos.get(s.a);
      const b = pos.get(s.b);
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      // Edges to the main character pull harder, so it ends up inside its cluster, not at its rim.
      const f = ((d * d) / s.len) * (s.a === main || s.b === main ? 3 : 1);
      a.dx += (dx / d) * f;
      a.dy += (dy / d) * f;
      b.dx -= (dx / d) * f;
      b.dy -= (dy / d) * f;
    }
    for (const [id, p] of pos) {
      // The character the page is about stays in the middle; the rest arranges around it.
      if (id === main) continue;
      const d = Math.max(1, Math.hypot(p.dx, p.dy));
      const step = Math.min(d, temp);
      p.x += (p.dx / d) * step;
      p.y += (p.dy / d) * step;
    }
  }

  // Fill the box: centre the network's bounding box and stretch it, each axis on its own but
  // never more than twice as much as the other, and never blow up a tiny network.
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of pos.values()) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  let sx = Math.min(2.5, iw / Math.max(1, x1 - x0));
  let sy = Math.min(2.5, ih / Math.max(1, y1 - y0));
  sx = Math.min(sx, sy * 2);
  sy = Math.min(sy, sx * 2);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  const out = new Map<number, Pos>();
  for (const [id, p] of pos) out.set(id, { x: cx + (p.x - mx) * sx, y: cy + (p.y - my) * sy });
  return out;
}

export function NetworkGraph({ data }: { data: Network }) {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const height = heightFor(data.nodes.length);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setWidth(Math.max(320, Math.floor(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pos = useMemo(() => layout(data, width, height), [data, width, height]);
  // Nodes the user dragged somewhere else. Kept while the network and the box stay the same
  // (a page refresh brings an equal network as a new object); a different one starts clean.
  const layoutKey = `${width}x${height}|${data.nodes.map((n) => n.id).join(",")}|${data.edges
    .map((e) => `${e.kind}:${e.a}:${e.b}`)
    .join(",")}`;
  const [moved, setMoved] = useState<{ key: string; at: Map<number, Pos> }>({ key: "", at: new Map() });
  const dragged = moved.key === layoutKey ? moved.at : new Map<number, Pos>();
  const at = (id: number) => dragged.get(id) ?? pos.get(id);
  const drag = useRef<{ id: number; ox: number; oy: number; sx: number; sy: number; moved: boolean } | null>(
    null,
  );
  /** Set when a drag ended, so the click that follows it does not open the character. */
  const suppressClick = useRef(false);

  const local = (ev: PointerEvent) => {
    const r = svgRef.current?.getBoundingClientRect();
    return { x: ev.clientX - (r?.left ?? 0), y: ev.clientY - (r?.top ?? 0) };
  };
  const onPointerDown = (id: number) => (ev: PointerEvent<SVGGElement>) => {
    if (ev.button !== 0) return;
    const p = at(id);
    if (!p) return;
    const pt = local(ev);
    drag.current = { id, ox: pt.x - p.x, oy: pt.y - p.y, sx: pt.x, sy: pt.y, moved: false };
    ev.currentTarget.setPointerCapture(ev.pointerId);
  };
  const onPointerMove = (ev: PointerEvent<SVGGElement>) => {
    const d = drag.current;
    if (!d) return;
    const pt = local(ev);
    // A few pixels of jitter are still a click.
    if (!d.moved && Math.hypot(pt.x - d.sx, pt.y - d.sy) < 4) return;
    d.moved = true;
    const next = {
      x: Math.min(width - 24, Math.max(24, pt.x - d.ox)),
      y: Math.min(height - 24, Math.max(24, pt.y - d.oy)),
    };
    setMoved((m) => ({ key: layoutKey, at: new Map(m.key === layoutKey ? m.at : []).set(d.id, next) }));
  };
  const onPointerUp = (ev: PointerEvent<SVGGElement>) => {
    const d = drag.current;
    if (!d) return;
    if (ev.currentTarget.hasPointerCapture(ev.pointerId))
      ev.currentTarget.releasePointerCapture(ev.pointerId);
    suppressClick.current = d.moved;
    drag.current = null;
  };
  const open = (id: number) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    router.push(`/character/${id}`);
  };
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
        {(["main", "alt", "linked", "copilot", "both"] as const)
          .filter((r) => roles.includes(r))
          .map((r) => (
            <LegendItem key={r} color={ROLE_COLOR[r]} label={ROLE_LABEL[r]} />
          ))}
        <span className="text-xs text-muted-foreground">
          · dashed = alt signal{roles.includes("linked") ? ", dotted = alt signal of a candidate" : ""}, solid
          = shared killmails · drag a portrait to move it
        </span>
        {dragged.size > 0 && (
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={() => setMoved({ key: layoutKey, at: new Map() })}
          >
            Reset layout
          </Button>
        )}
      </div>
      <div ref={ref} className="relative w-full">
        <svg
          ref={svgRef}
          width={width}
          height={height}
          className="block select-none"
          role="img"
          aria-label="Character network"
        >
          <title>Character network</title>
          <g>
            {data.edges.map((e) => {
              const a = at(e.a);
              const b = at(e.b);
              if (!a || !b) return null;
              const dim = neighbours && !(neighbours.has(e.a) && neighbours.has(e.b));
              return (
                <line
                  key={`${e.kind}:${e.a}:${e.b}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke={
                    e.kind === "copilot" ? SERIES.in : e.kind === "chain" ? ROLE_COLOR.linked : SERIES.out
                  }
                  strokeWidth={
                    e.kind === "copilot" ? 1 + (e.weight / maxCopilot) * 3 : e.kind === "chain" ? 2 : 1.5
                  }
                  strokeLinecap={e.kind === "chain" ? "round" : undefined}
                  strokeDasharray={DASH[e.kind]}
                  strokeOpacity={dim ? 0.08 : e.kind === "copilot" ? 0.5 : 0.85}
                />
              );
            })}
          </g>
          {data.nodes.map((n) => {
            const p = at(n.id);
            if (!p) return null;
            const r =
              n.role === "main"
                ? 22
                : n.role === "linked"
                  ? 13 + Math.min(4, (n.via?.length ?? 1) - 1 + Math.sqrt(n.sharedKills))
                  : 14 + Math.min(6, n.score / 15 + Math.sqrt(n.sharedKills));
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
                className="cursor-grab touch-none outline-none active:cursor-grabbing [&:focus-visible>circle:first-child]:stroke-foreground"
                onMouseEnter={() => setHover(n.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(n.id)}
                onBlur={() => setHover(null)}
                onPointerDown={onPointerDown(n.id)}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onClick={() => open(n.id)}
                onKeyDown={(ev) => ev.key === "Enter" && router.push(`/character/${n.id}`)}
              >
                <circle
                  r={r + 2.5}
                  fill="var(--card)"
                  stroke={ROLE_COLOR[n.role]}
                  strokeWidth={2.5}
                  strokeDasharray={n.role === "linked" ? "3 2.5" : undefined}
                />
                {!n.name && (
                  // Name still being fetched: a turning arc around the portrait, like a spinner.
                  <circle
                    r={r + 6}
                    fill="none"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    strokeDasharray={`${(r + 6) * 1.6} ${(r + 6) * 4.7}`}
                    strokeLinecap="round"
                    className="pointer-events-none animate-spin"
                    style={{ transformBox: "fill-box", transformOrigin: "center" }}
                  />
                )}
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
                {(n.role === "main" ||
                  n.role === "linked" ||
                  !n.name ||
                  hover === n.id ||
                  (n.role !== "copilot" && n.score >= 35)) && (
                  <text
                    y={r + 15}
                    textAnchor="middle"
                    className={`text-[11px] ${n.name ? "fill-foreground" : "animate-pulse fill-muted-foreground"}`}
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
            {!hovered.name && <PendingNote />}
            {hovered.role === "linked" ? (
              <>
                {hovered.via?.map((v) => (
                  <div key={v.id}>
                    via {v.name ?? `#${v.id}`}: {v.toMain} → {v.toLinked}
                  </div>
                ))}
                <div className="text-muted-foreground">Direct score: {hovered.score}</div>
              </>
            ) : (
              hovered.score > 0 && <div>Alt score: {hovered.score}</div>
            )}
            {hovered.sharedKills > 0 && <div>Shared killmails: {hovered.sharedKills}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Hover line for a pilot whose name is still being fetched; the tab refetches until it is in. */
function PendingNote() {
  return (
    <div className="flex max-w-60 items-start gap-1 text-muted-foreground">
      <LoaderCircleIcon className="mt-0.5 size-3 shrink-0 animate-spin text-primary" aria-hidden />
      {namePendingTitle({ live: true })}
    </div>
  );
}
